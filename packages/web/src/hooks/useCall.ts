import { useCallback, useLayoutEffect, useReducer, useRef, useState } from "react";
import type { IceServer, ServerMessage, SignalPayload } from "@video-call/core";
import { callReducer, initialCallState, statusText } from "../lib/callMachine";
import { config } from "../lib/config";
import { fetchIceServers } from "../lib/ice";
import { useCallTimer } from "./useCallTimer";
import { useMedia, type MediaError } from "./useMedia";
import { usePeerConnection } from "./usePeerConnection";
import { useSignaling } from "./useSignaling";

/** How long to wait for an ICE restart (or the offerer's restart) before giving up. */
const RECOVERY_TIMEOUT_MS = 20_000;

/**
 * Composes media, signaling, peer connection and timer, and drives the call
 * state machine. Components only read what this returns.
 */
export function useCall(roomId: string) {
  const [state, dispatch] = useReducer(callReducer, initialCallState);
  const [remoteStream, setRemoteStream] = useState<MediaStream | null>(null);
  const [relay, setRelay] = useState(true);
  const [mediaError, setMediaError] = useState<MediaError | null>(null);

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
    timer.reset();
    peer.create(iceServers.current, local, offerer);
    dispatch({ type: "PEER_PRESENT" });
    return true;
  };

  const backToWaiting = () => {
    clearRecovery();
    peer.close();
    timer.reset();
    dispatch({ type: "PEER_LEFT" });
  };

  const teardown = () => {
    clearRecovery();
    peer.close();
    signaling.close();
  };

  const finish = (sendBye: boolean) => {
    if (sendBye) signaling.send({ action: "signal", payload: { type: "bye" } });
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

  const onMessage = (msg: ServerMessage) => {
    const run = (p: Promise<unknown>) =>
      p.catch((err: Error) => console.warn("Signaling step failed:", err.name));

    switch (msg.type) {
      case "joined": {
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
      case "offer":
        if (!peer.info()) newPeer(false);
        run(peer.handleSignal(msg));
        return;
      case "answer":
      case "candidate":
        run(peer.handleSignal(msg));
        return;
      case "bye":
        finish(false);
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
      if (backendReachable.current) {
        media.stop();
        dispatch({ type: "ROOM_FULL" });
      } else {
        fail("Couldn't reach the call service. Check your connection and try again.");
      }
    },
  });

  useLayoutEffect(() => {
    sendSignalRef.current = (payload) => signaling.send({ action: "signal", payload });
    onPcStateRef.current = onPcState;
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
    signaling.connect(config.wsUrl, roomId);
  }, [media, roomId, signaling]);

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
    join,
    retry: join,
    hangUp: () => finish(true),
  };
}
