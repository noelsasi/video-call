import { useCallback, useEffect, useLayoutEffect, useRef } from "react";
import type { IceServer, SignalPayload } from "@video-call/core";
import { CandidateQueue } from "../lib/candidateQueue";

export interface PeerHandlers {
  sendSignal(payload: SignalPayload): void;
  onRemoteStream(stream: MediaStream | null): void;
  onConnectionState(state: RTCPeerConnectionState): void;
}

interface Session {
  pc: RTCPeerConnection;
  queue: CandidateQueue;
  offerer: boolean;
  restarted: boolean;
}

/**
 * RTCPeerConnection lifecycle: offer/answer, trickle ICE with a candidate
 * queue, and a single ICE restart (offerer only).
 */
export function usePeerConnection(handlers: PeerHandlers) {
  const h = useRef(handlers);
  useLayoutEffect(() => {
    h.current = handlers;
  });
  const session = useRef<Session | null>(null);

  const close = useCallback(() => {
    const s = session.current;
    session.current = null;
    if (!s) return;
    s.pc.onicecandidate = s.pc.ontrack = s.pc.onconnectionstatechange = null;
    s.pc.close();
    h.current.onRemoteStream(null);
  }, []);

  /** Replace any existing connection with a fresh one using the same local stream. */
  const create = useCallback(
    (iceServers: IceServer[], local: MediaStream, offerer: boolean) => {
      close();
      const pc = new RTCPeerConnection({ iceServers });
      const s: Session = { pc, queue: new CandidateQueue(pc), offerer, restarted: false };
      session.current = s;

      local.getTracks().forEach((t) => pc.addTrack(t, local));

      pc.onicecandidate = (e) => {
        if (e.candidate)
          h.current.sendSignal({ type: "candidate", candidate: e.candidate.toJSON() });
      };
      pc.ontrack = (e) => {
        h.current.onRemoteStream(e.streams[0] ?? new MediaStream([e.track]));
      };
      pc.onconnectionstatechange = () => {
        if (session.current === s) h.current.onConnectionState(pc.connectionState);
      };
      return s;
    },
    [close],
  );

  const sendOffer = useCallback(async (iceRestart = false) => {
    const s = session.current;
    if (!s) return;
    const offer = await s.pc.createOffer({ iceRestart });
    await s.pc.setLocalDescription(offer);
    h.current.sendSignal({ type: "offer", sdp: offer.sdp ?? "" });
  }, []);

  /** Handle offer/answer/candidate. Returns false if there was no session to apply it to. */
  const handleSignal = useCallback(async (payload: SignalPayload): Promise<boolean> => {
    const s = session.current;
    if (!s) return false;
    const { pc, queue } = s;
    switch (payload.type) {
      case "offer": {
        await pc.setRemoteDescription({ type: "offer", sdp: payload.sdp });
        await queue.flush();
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        h.current.sendSignal({ type: "answer", sdp: answer.sdp ?? "" });
        return true;
      }
      case "answer":
        if (pc.signalingState !== "have-local-offer") return true;
        await pc.setRemoteDescription({ type: "answer", sdp: payload.sdp });
        await queue.flush();
        return true;
      case "candidate":
        if (payload.candidate) await queue.add(payload.candidate as RTCIceCandidateInit);
        return true;
      case "bye":
        return true;
    }
  }, []);

  /** Offerer performs exactly one ICE restart. Returns false if it was already used. */
  const restartIceOnce = useCallback(async (): Promise<boolean> => {
    const s = session.current;
    if (!s || !s.offerer || s.restarted) return false;
    s.restarted = true;
    await sendOffer(true);
    return true;
  }, [sendOffer]);

  const info = useCallback(
    () =>
      session.current
        ? {
            offerer: session.current.offerer,
            restarted: session.current.restarted,
            state: session.current.pc.connectionState,
          }
        : null,
    [],
  );

  useEffect(() => close, [close]);

  return { create, close, sendOffer, handleSignal, restartIceOnce, info };
}
