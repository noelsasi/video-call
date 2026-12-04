import { useCallback, useEffect, useLayoutEffect, useReducer, useRef, useState } from "react";
import type {
  DataChannelMessage,
  IceServer,
  Role,
  ServerMessage,
  SignalPayload,
} from "@video-call/core";
import { callReducer, initialCallState, statusText } from "../lib/callMachine";
import { config } from "../lib/config";
import { fetchIceServers } from "../lib/ice";
import { fetchRoomStatus, hostToken } from "../lib/rooms";
import { getLocation, type GeoResult } from "../lib/location";
import { useCallTimer } from "./useCallTimer";
import { useMedia, type MediaError } from "./useMedia";
import { usePeerConnection } from "./usePeerConnection";
import { useSignaling } from "./useSignaling";

/** How long to wait for an ICE restart (or the offerer's restart) before giving up. */
const RECOVERY_TIMEOUT_MS = 20_000;

export interface GuestLocation {
  lat: number;
  lng: number;
  accuracy: number;
}

/**
 * Composes media, signaling, peer connection and timer, and drives the call
 * state machine. Components only read what this returns.
 */
export function useCall(roomId: string) {
  const [state, dispatch] = useReducer(callReducer, initialCallState);
  const [remoteStream, setRemoteStream] = useState<MediaStream | null>(null);
  const [relay, setRelay] = useState(true);
  const [mediaError, setMediaError] = useState<MediaError | null>(null);
  // The host token (if any) is fixed for this room; its presence marks the host.
  const [isHost] = useState(() => hostToken.get(roomId) !== "");
  const [role, setRole] = useState<Role>(isHost ? "host" : "guest");
  // Host side: the guest's shared location. Guest side: the status of its own share.
  const [guestLocation, setGuestLocation] = useState<GuestLocation | null>(null);
  const [locationShare, setLocationShare] = useState<"idle" | "sharing" | "shared" | "denied">(
    "idle",
  );

  const media = useMedia();
  const timer = useCallTimer();

  const iceServers = useRef<IceServer[]>([]);
  const backendReachable = useRef(true);
  const recoveryTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const answererWaitedForRestart = useRef(false);
  const sendSignalRef = useRef<(p: SignalPayload) => void>(() => {});
  const onPcStateRef = useRef<(s: RTCPeerConnectionState) => void>(() => {});

  const peer = usePeerConnection({
    sendSignal: (p) => sendSignalRef.current(p),
    onRemoteStream: setRemoteStream,
    onConnectionState: (s) => onPcStateRef.current(s),
    onData: (msg: DataChannelMessage) => {
      if (msg.kind === "location") {
        setGuestLocation({ lat: msg.lat, lng: msg.lng, accuracy: msg.accuracy });
      }
    },
  });

  const clearRecovery = () => {
    clearTimeout(recoveryTimer.current);
    recoveryTimer.current = undefined;
  };

  const newPeer = (offerer: boolean) => {
    const local = media.streamRef.current;
    if (!local) return false;
    clearRecovery();
    answererWaitedForRestart.current = false;
    setGuestLocation(null);
    timer.reset();
    peer.create(iceServers.current, local, offerer);
    dispatch({ type: "PEER_PRESENT" });
    return true;
  };

  const backToWaiting = () => {
    clearRecovery();
    peer.close();
    setGuestLocation(null);
    timer.reset();
    dispatch({ type: "PEER_LEFT" });
  };

  const teardown = () => {
    clearRecovery();
    peer.close();
    signaling.close();
  };

  /** Hang up. The host ends the room for everyone; a guest just leaves. */
  const finish = () => {
    if (role === "host") {
      signaling.send({ action: "end" });
    } else {
      signaling.send({ action: "signal", payload: { type: "bye" } });
    }
    const seconds = timer.stop();
    teardown();
    media.stop();
    dispatch({ type: "HANG_UP", seconds });
  };

  const fail = (message: string) => {
    timer.stop();
    teardown(); // leaving the room lets the other side reset to waiting
    dispatch({ type: "FAIL", message });
  };

  const linkEnded = () => {
    timer.stop();
    teardown();
    media.stop();
    dispatch({ type: "ROOM_ENDED" });
  };

  const onMessage = (msg: ServerMessage) => {
    const run = (p: Promise<unknown>) =>
      p.catch((err: Error) => console.warn("Signaling step failed:", err.name));

    switch (msg.type) {
      case "joined": {
        setRole(msg.role);
        const current = peer.info();
        if (msg.peers >= 2 && !current) newPeer(false); // we are the joiner: wait for the offer
        if (msg.peers === 1 && current && current.state !== "connected") backToWaiting();
        return;
      }
      case "peer-joined":
        // A fresh peer (first join or after a refresh). We are the offerer.
        if (newPeer(true)) run(peer.sendOffer());
        return;
      case "peer-left":
        // The signaling socket can drop while media is fine; only reset if media is down.
        if (peer.info()?.state === "connected") return;
        backToWaiting();
        return;
      case "room-ended":
        // The host ended the call; the link is now dead.
        linkEnded();
        return;
      case "offer":
        if (!peer.info()) newPeer(false);
        run(peer.handleSignal(msg));
        return;
      case "answer":
      case "candidate":
        run(peer.handleSignal(msg));
        return;
      case "bye":
        // The guest left. Host (or the other side) resets to waiting if media dropped.
        if (peer.info()?.state === "connected") return;
        backToWaiting();
        return;
      case "error":
        console.warn("Signaling error:", msg.message);
        return;
      case "pong":
        return;
    }
  };

  const onPcState = (s: RTCPeerConnectionState) => {
    if (s === "connected") {
      clearRecovery();
      answererWaitedForRestart.current = false;
      timer.start();
      dispatch({ type: "PC_CONNECTED" });
    } else if (s === "disconnected") {
      dispatch({ type: "PC_INTERRUPTED" });
    } else if (s === "failed") {
      const info = peer.info();
      const canRecover = info?.offerer ? !info.restarted : !answererWaitedForRestart.current;
      if (!canRecover) {
        fail("The connection was lost.");
        return;
      }
      dispatch({ type: "PC_INTERRUPTED" });
      if (info?.offerer) {
        peer.restartIceOnce().catch(() => fail("The connection was lost."));
      } else {
        answererWaitedForRestart.current = true; // the offerer restarts ICE; we answer
      }
      clearRecovery();
      recoveryTimer.current = setTimeout(() => {
        if (peer.info()?.state !== "connected") fail("The connection was lost.");
      }, RECOVERY_TIMEOUT_MS);
    }
  };

  const signaling = useSignaling({
    onMessage: (m) => onMessage(m),
    onRejected: () => {
      if (!backendReachable.current) {
        fail("Couldn't reach the call service. Check your connection and try again.");
        return;
      }
      media.stop();
      // A refused connection is almost always a full room or a link that just ended.
      // Re-check so the guest sees the right message.
      void fetchRoomStatus(roomId).then((r) => {
        if (r.status === "ended") dispatch({ type: "ROOM_ENDED" });
        else if (r.status === "not-found") dispatch({ type: "NOT_FOUND" });
        else dispatch({ type: "ROOM_FULL" });
      });
    },
  });

  useLayoutEffect(() => {
    sendSignalRef.current = (payload) => signaling.send({ action: "signal", payload });
    onPcStateRef.current = onPcState;
  });

  // Guests check the room before joining, so an ended or missing link shows the
  // right screen without a wasted camera prompt. Hosts own the room and skip this.
  useEffect(() => {
    if (isHost) return;
    let cancelled = false;
    void fetchRoomStatus(roomId).then((r) => {
      if (cancelled) return;
      if (r.status === "ended") dispatch({ type: "ROOM_ENDED" });
      else if (r.status === "not-found") dispatch({ type: "NOT_FOUND" });
      else if (r.full) dispatch({ type: "ROOM_FULL" });
    });
    return () => {
      cancelled = true;
    };
  }, [isHost, roomId]);

  /** Must run from a click: browsers only show the permission prompt on a user gesture. */
  const join = useCallback(async () => {
    dispatch({ type: "JOIN" });
    setMediaError(null);
    const result = await media.request();
    if (typeof result === "string") {
      setMediaError(result);
      dispatch({ type: "MEDIA_DENIED" });
      return;
    }
    const ice = await fetchIceServers();
    iceServers.current = ice.iceServers;
    backendReachable.current = ice.reachable;
    setRelay(ice.relay);
    dispatch({ type: "MEDIA_GRANTED" });
    signaling.connect(config.wsUrl, roomId, hostToken.get(roomId));
  }, [media, roomId, signaling]);

  /** Guest action: consent to sharing location, then send it to the host. */
  const shareLocation = useCallback(async () => {
    setLocationShare("sharing");
    const result: GeoResult = await getLocation();
    if (result.ok) {
      setLocationShare(peer.sendData({ kind: "location", ...result.position }) ? "shared" : "idle");
    } else {
      setLocationShare("denied");
    }
  }, [peer]);

  return {
    state,
    status: statusText(state),
    seconds: timer.seconds,
    localStream: media.stream,
    remoteStream,
    micOn: media.micOn,
    camOn: media.camOn,
    toggleMic: media.toggleMic,
    toggleCam: media.toggleCam,
    relay,
    mediaError,
    role,
    guestLocation,
    locationShare,
    shareLocation,
    join,
    retry: join,
    hangUp: finish,
  };
}
