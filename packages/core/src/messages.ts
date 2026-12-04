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

// ---- Roles and rooms ----

/** The host creates the room (and can end it); everyone else is a guest. */
export type Role = "host" | "guest";

export type RoomStatus = "open" | "ended" | "not-found";

/** Longest label an admin can give a room (e.g. "Call with Priya"). */
export const MAX_ROOM_LABEL = 60;

/** POST /rooms (admin only) body. */
export interface CreateRoomRequest {
  label?: string;
}

/** POST /rooms (admin only) → a fresh room plus the host's private token. */
export interface CreateRoomResponse {
  roomId: string;
  hostToken: string;
}

/** POST /rooms/:roomId/host (admin only) → a new host token for an open room. */
export interface HostTokenResponse {
  hostToken: string;
}

/** GET /rooms/:roomId → what a guest's browser checks before connecting. */
export interface RoomStatusResponse {
  status: RoomStatus;
  /** true when the room already holds two people. */
  full: boolean;
}

/** One row of the admin's room list. */
export interface RoomSummary {
  roomId: string;
  label: string;
  status: "open" | "ended";
  /** Epoch milliseconds. */
  createdAt: number;
  endedAt?: number;
  /** People connected right now (0 for ended rooms). */
  peers: number;
}

/** GET /rooms (admin only), newest first. */
export interface ListRoomsResponse {
  rooms: RoomSummary[];
}

// ---- Client → server ----

export type ClientMessage =
  | { action: "join"; resume?: boolean }
  | { action: "signal"; payload: SignalPayload }
  | { action: "ping" };

// ---- Server → client ----

export type ServerMessage =
  | { type: "joined"; peers: number; role: Role }
  | { type: "peer-joined" }
  | { type: "peer-left" }
  | { type: "room-ended" }
  | { type: "pong" }
  | { type: "error"; message: string }
  | SignalPayload;

// ---- Peer-to-peer data channel (never touches the backend) ----

/**
 * Sent over the WebRTC data channel directly between the two browsers.
 * The guest shares location only after consenting; the host displays it.
 */
export type DataChannelMessage = {
  kind: "location";
  lat: number;
  lng: number;
  accuracy: number;
};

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

export function parseDataChannelMessage(raw: string): DataChannelMessage | null {
  try {
    const v: unknown = JSON.parse(raw);
    if (
      isObject(v) &&
      v.kind === "location" &&
      typeof v.lat === "number" &&
      typeof v.lng === "number" &&
      typeof v.accuracy === "number"
    ) {
      return { kind: "location", lat: v.lat, lng: v.lng, accuracy: v.accuracy };
    }
    return null;
  } catch {
    return null;
  }
}
