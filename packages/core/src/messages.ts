/**
 * Signaling message schemas shared by the browser and the Lambdas.
 *
 * Client → server messages are routed by API Gateway on `action`.
 * Server → client messages are discriminated by `type`.
 */

// ---- Peer-to-peer payloads (forwarded unchanged by the `signal` route) ----

export type SignalPayload =
  | { type: "offer"; sdp: string }
  | { type: "answer"; sdp: string }
  | { type: "candidate"; candidate: RTCIceCandidateLike | null }
  | { type: "bye" };

/** Structural copy of RTCIceCandidateInit so this file has no DOM dependency. */
export interface RTCIceCandidateLike {
  candidate?: string;
  sdpMid?: string | null;
  sdpMLineIndex?: number | null;
  usernameFragment?: string | null;
}

export const SIGNAL_TYPES = ["offer", "answer", "candidate", "bye"] as const;

// ---- Client → server ----

export type ClientMessage =
  | { action: "join"; resume?: boolean }
  | { action: "signal"; payload: SignalPayload }
  | { action: "ping" };

// ---- Server → client ----

export type ServerMessage =
  | { type: "joined"; peers: number }
  | { type: "peer-joined" }
  | { type: "peer-left" }
  | { type: "pong" }
  | { type: "error"; message: string }
  | SignalPayload;

// ---- ICE endpoint ----

export interface IceServer {
  urls: string | string[];
  username?: string;
  credential?: string;
}

export interface IceResponse {
  iceServers: IceServer[];
  /** false when TURN credentials could not be minted and only STUN is returned. */
  relay: boolean;
}

// ---- Guards ----

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null;
}

/** Light validation: shape of `type` only. Payload contents are opaque to the server. */
export function isSignalPayload(v: unknown): v is SignalPayload {
  return (
    isObject(v) &&
    typeof v.type === "string" &&
    (SIGNAL_TYPES as readonly string[]).includes(v.type)
  );
}

export function parseServerMessage(raw: string): ServerMessage | null {
  try {
    const v: unknown = JSON.parse(raw);
    return isObject(v) && typeof v.type === "string" ? (v as ServerMessage) : null;
  } catch {
    return null;
  }
}
