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
import { adminKey, endRoom, fetchRoomStatus, hostToken } from "../lib/rooms";
import { getLocation, type GeoPosition } from "../lib/location";
import { useCallTimer } from "./useCallTimer";
import { useMedia, type MediaError } from "./useMedia";
import { usePeerConnection } from "./usePeerConnection";
import { useSignaling } from "./useSignaling";

/** How long to wait for an ICE restart (or the offerer's restart) before giving up. */
const RECOVERY_TIMEOUT_MS = 20_000;

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return Promise.race([
    p,
    new Promise<T>((_, reject) => setTimeout(() => reject(new Error("timed out")), ms)),
  ]);
}

/**
 * Guest location sharing. The browser's own Allow/Block prompt is the consent;
 * the UI also tells the guest plainly that the host sees it.
 *   asking  → waiting on the browser prompt
 *   pending → allowed; sends as soon as the call's data channel opens
 *   shared  → sent to the host
 *   denied  → blocked or unavailable (the guest can tap Share to try again)
 */
export type LocationShare = "idle" | "asking" | "pending" | "shared" | "denied";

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
  const [locationShare, setLocationShare] = useState<LocationShare>("idle");
  // Host hang-up: true while the end request is in flight; false afterwards if the
  // server could not confirm the link expired.
  const [hangingUp, setHangingUp] = useState(false);
  const [endConfirmed, setEndConfirmed] = useState(true);
  // A short message shown over the call (e.g. "Only one camera available").
  const [notice, setNotice] = useState<string | null>(null);
  const noticeTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const media = useMedia();
  const timer = useCallTimer();

  const iceServers = useRef<IceServer[]>([]);
  const backendReachable = useRef(true);
  const recoveryTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const answererWaitedForRestart = useRef(false);
  const sendSignalRef = useRef<(p: SignalPayload) => void>(() => {});
  const onPcStateRef = useRef<(s: RTCPeerConnectionState) => void>(() => {});
  const ending = useRef(false);
  const myPosition = useRef<GeoPosition | null>(null);

  const peer = usePeerConnection({
    sendSignal: (p) => sendSignalRef.current(p),
    onRemoteStream: setRemoteStream,
    onConnectionState: (s) => onPcStateRef.current(s),
    onData: (msg: DataChannelMessage) => {
      if (msg.kind === "location") {
        setGuestLocation({ lat: msg.lat, lng: msg.lng, accuracy: msg.accuracy });
      }
    },
    // (Re)opened channel, e.g. after a reconnect: send the guest's location again.
    onDataOpen: () => sendMyPosition(),
  });

  /** Send the guest's position if we have one and the data channel is open. */
  const sendMyPosition = () => {
    const pos = myPosition.current;
    if (pos && peer.sendData({ kind: "location", ...pos })) setLocationShare("shared");
  };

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

  /**
   * Hang up. The host ends the room for everyone (and the link for good); a guest
   * just leaves. The host waits for the server to confirm before closing anything,
   * so the guest is always told the call ended.
   */
  const finish = async () => {
    if (ending.current) return;
    ending.current = true;
    if (role === "host") {
      setHangingUp(true);
      try {
        await withTimeout(
          endRoom(roomId, {
            hostToken: hostToken.get(roomId) || undefined,
            adminKey: adminKey.get() || undefined,
          }),
          8000,
        );
        hostToken.clear(roomId);
      } catch (err) {
        console.warn("Could not confirm the call ended:", (err as Error).message);
        setEndConfirmed(false);
      }
    } else {
      signaling.send({ action: "signal", payload: { type: "bye" } });
    }
    const seconds = timer.stop();
    teardown();
    media.stop();
    dispatch({ type: "HANG_UP", seconds });
  };

  /**
   * The connection failed. For a guest, first check whether the host ended the
   * call: if so, show "call ended" (no Retry), otherwise offer Retry.
   */
  const fail = (message: string) => {
    timer.stop();
    teardown(); // leaving the room lets the other side reset to waiting
    if (role === "host") {
      dispatch({ type: "FAIL", message });
      return;
    }
    void fetchRoomStatus(roomId).then((r) => {
      if (r.status === "ended" || r.status === "not-found") {
        media.stop();
        dispatch({ type: "ROOM_ENDED" });
      } else {
        dispatch({ type: "FAIL", message });
      }
    });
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
        // The host ended the call; the link is now dead. (The host itself also
        // receives this while its own end request is in flight: ignore it.)
        if (ending.current) return;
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

  /** Ask the browser for the guest's location (shows its native Allow/Block prompt). */
  const requestLocation = async () => {
    setLocationShare("asking");
    const result = await getLocation();
    if (!result.ok) {
      setLocationShare("denied");
      return;
    }
    myPosition.current = result.position;
    setLocationShare("pending");
    sendMyPosition(); // goes now if already connected; otherwise when the channel opens
  };
  const requestLocationRef = useRef(requestLocation);
  useLayoutEffect(() => {
    requestLocationRef.current = requestLocation;
  });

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
    // Guests: right after camera and mic, the browser asks about location too.
    // Nothing is sent unless they allow it; it reaches the host peer-to-peer.
    if (!isHost && !myPosition.current) void requestLocationRef.current();
  }, [isHost, media, roomId, signaling]);

  const flash = useCallback((message: string) => {
    setNotice(message);
    clearTimeout(noticeTimer.current);
    noticeTimer.current = setTimeout(() => setNotice(null), 2500);
  }, []);

  /** Switch between front and back camera, live in the call. */
  const flipCamera = useCallback(async () => {
    if (!media.canFlip) {
      flash("Only one camera available");
      return;
    }
    const track = await media.flipCamera();
    if (!track) {
      flash("Couldn't switch camera");
      return;
    }
    await peer
      .replaceVideoTrack(track)
      .catch((err: Error) => console.warn("Could not switch camera:", err.name));
  }, [flash, media, peer]);

  /** Guest action: share location after having blocked or dismissed the prompt. */
  const shareLocation = useCallback(() => void requestLocationRef.current(), []);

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
    canFlip: media.canFlip,
    facing: media.facing,
    flipCamera,
    notice,
    relay,
    mediaError,
    role,
    guestLocation,
    locationShare,
    shareLocation,
    join,
    retry: join,
    hangUp: () => void finish(),
    hangingUp,
    endConfirmed,
  };
}
