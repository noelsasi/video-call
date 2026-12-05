import { useCallback, useEffect, useLayoutEffect, useRef } from "react";
import type { DataChannelMessage, IceServer, SignalPayload } from "@video-call/core";
import { parseDataChannelMessage } from "@video-call/core";
import { CandidateQueue } from "../lib/candidateQueue";

export interface PeerHandlers {
  sendSignal(payload: SignalPayload): void;
  onRemoteStream(stream: MediaStream | null): void;
  onConnectionState(state: RTCPeerConnectionState): void;
  /** A message arrived over the peer-to-peer data channel (e.g. the guest's location). */
  onData(message: DataChannelMessage): void;
  /** The data channel opened (again, after a reconnect); queued data can be sent now. */
  onDataOpen?(): void;
}

interface Session {
  pc: RTCPeerConnection;
  queue: CandidateQueue;
  offerer: boolean;
  restarted: boolean;
  channel: RTCDataChannel | null;
}

const DATA_LABEL = "meta";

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
    s.pc.onicecandidate = s.pc.ontrack = s.pc.onconnectionstatechange = s.pc.ondatachannel = null;
    s.channel?.close();
    s.pc.close();
    h.current.onRemoteStream(null);
  }, []);

  const wireChannel = (s: Session, channel: RTCDataChannel) => {
    s.channel = channel;
    channel.onmessage = (e) => {
      const msg = typeof e.data === "string" ? parseDataChannelMessage(e.data) : null;
      if (msg) h.current.onData(msg);
    };
    const opened = () => {
      if (session.current === s) h.current.onDataOpen?.();
    };
    if (channel.readyState === "open") opened();
    else channel.onopen = opened;
  };

  /** Replace any existing connection with a fresh one using the same local stream. */
  const create = useCallback(
    (iceServers: IceServer[], local: MediaStream, offerer: boolean) => {
      close();
      const pc = new RTCPeerConnection({ iceServers });
      const s: Session = {
        pc,
        queue: new CandidateQueue(pc),
        offerer,
        restarted: false,
        channel: null,
      };
      session.current = s;

      local.getTracks().forEach((t) => pc.addTrack(t, local));

      // The offerer opens the data channel; the answerer receives it.
      if (offerer) {
        wireChannel(s, pc.createDataChannel(DATA_LABEL));
      } else {
        pc.ondatachannel = (e) => {
          if (e.channel.label === DATA_LABEL) wireChannel(s, e.channel);
        };
      }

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

  /** Send a message over the data channel. Returns false if it isn't open yet. */
  const sendData = useCallback((message: DataChannelMessage): boolean => {
    const channel = session.current?.channel;
    if (channel?.readyState !== "open") return false;
    channel.send(JSON.stringify(message));
    return true;
  }, []);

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

  /** Swap the outgoing camera track (e.g. after a front/back flip). No renegotiation. */
  const replaceVideoTrack = useCallback(async (track: MediaStreamTrack) => {
    const pc = session.current?.pc;
    if (!pc) return; // no call yet: the next connection picks up the new track itself
    const sender =
      pc.getSenders().find((x) => x.track?.kind === "video") ??
      pc.getTransceivers().find((t) => t.receiver.track.kind === "video")?.sender;
    await sender?.replaceTrack(track);
  }, []);

  useEffect(() => close, [close]);

  return {
    create,
    close,
    sendOffer,
    handleSignal,
    restartIceOnce,
    sendData,
    replaceVideoTrack,
    info,
  };
}
