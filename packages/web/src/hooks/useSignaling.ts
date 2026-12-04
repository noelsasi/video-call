import { useCallback, useEffect, useLayoutEffect, useRef } from "react";
import type { ClientMessage } from "@video-call/core";
import { SignalingClient, type SignalingHandlers } from "../lib/signalingClient";

/** Owns the signaling socket. Handlers may change every render; the socket does not. */
export function useSignaling(handlers: SignalingHandlers) {
  const handlersRef = useRef(handlers);
  useLayoutEffect(() => {
    handlersRef.current = handlers;
  });
  const clientRef = useRef<SignalingClient | null>(null);

  const connect = useCallback((url: string, roomId: string, hostToken = "") => {
    clientRef.current?.close();
    const client = new SignalingClient(
      url,
      roomId,
      {
        onMessage: (m) => handlersRef.current.onMessage(m),
        onRejected: () => handlersRef.current.onRejected(),
      },
      hostToken,
    );
    clientRef.current = client;
    client.connect();
  }, []);

  const send = useCallback((msg: ClientMessage) => clientRef.current?.send(msg), []);

  const close = useCallback(() => {
    clientRef.current?.close();
    clientRef.current = null;
  }, []);

  useEffect(() => close, [close]);

  return { connect, send, close };
}
