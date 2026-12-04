/**
 * The call state machine — the single source of truth for what the UI shows.
 *
 *   idle → requesting-media → media-denied | waiting-for-peer → connecting
 *        → connected ⇄ reconnecting → ended
 *   plus terminal `room-full`, `link-ended` (the host ended it / link expired),
 *   `not-found` (bad or unknown link) and `error` (error allows Retry).
 */
export type CallStatus =
  | "idle"
  | "requesting-media"
  | "media-denied"
  | "waiting-for-peer"
  | "connecting"
  | "connected"
  | "reconnecting"
  | "ended"
  | "room-full"
  | "link-ended"
  | "not-found"
  | "error";

export interface CallState {
  status: CallStatus;
  /** Seconds the call lasted; set when entering `ended`. */
  endedAfterSeconds?: number;
  errorMessage?: string;
}

export type CallEvent =
  | { type: "JOIN" }
  | { type: "MEDIA_GRANTED" }
  | { type: "MEDIA_DENIED" }
  | { type: "PEER_PRESENT" }
  | { type: "PEER_LEFT" }
  | { type: "PC_CONNECTED" }
  | { type: "PC_INTERRUPTED" }
  | { type: "ROOM_FULL" }
  | { type: "ROOM_ENDED" }
  | { type: "NOT_FOUND" }
  | { type: "HANG_UP"; seconds: number }
  | { type: "FAIL"; message: string };

export const initialCallState: CallState = { status: "idle" };

const IN_CALL: CallStatus[] = ["waiting-for-peer", "connecting", "connected", "reconnecting"];
const TERMINAL: CallStatus[] = ["ended", "room-full", "link-ended", "not-found"];

export function callReducer(state: CallState, event: CallEvent): CallState {
  const s = state.status;
  switch (event.type) {
    case "JOIN":
      return s === "idle" || s === "media-denied" || s === "error"
        ? { status: "requesting-media" }
        : state;
    case "MEDIA_GRANTED":
      return s === "requesting-media" ? { status: "waiting-for-peer" } : state;
    case "MEDIA_DENIED":
      return s === "requesting-media" ? { status: "media-denied" } : state;
    case "PEER_PRESENT":
      return s === "waiting-for-peer" || s === "connected" || s === "reconnecting"
        ? { status: "connecting" }
        : state;
    case "PEER_LEFT":
      // Callers only send this when media is not connected (see useCall).
      return IN_CALL.includes(s) ? { status: "waiting-for-peer" } : state;
    case "PC_CONNECTED":
      return s === "connecting" || s === "reconnecting" || s === "waiting-for-peer"
        ? { status: "connected" }
        : state;
    case "PC_INTERRUPTED":
      return s === "connected" ? { status: "reconnecting" } : state;
    case "ROOM_FULL":
      return s === "idle" || s === "requesting-media" || s === "waiting-for-peer"
        ? { status: "room-full" }
        : state;
    case "ROOM_ENDED":
      // The host ended the call; the link is now dead. Valid from idle (pre-join
      // check) or any live state.
      return TERMINAL.includes(s) ? state : { status: "link-ended" };
    case "NOT_FOUND":
      return s === "idle" ? { status: "not-found" } : state;
    case "HANG_UP":
      return IN_CALL.includes(s) ? { status: "ended", endedAfterSeconds: event.seconds } : state;
    case "FAIL":
      return TERMINAL.includes(s) ? state : { status: "error", errorMessage: event.message };
  }
}

/** Friendly status text for every state (also announced via aria-live). */
export function statusText(state: CallState): string {
  switch (state.status) {
    case "idle":
      return "Ready to join";
    case "requesting-media":
      return "Asking for camera and microphone…";
    case "media-denied":
      return "Camera or microphone is blocked";
    case "waiting-for-peer":
      return "Waiting for the other person to join…";
    case "connecting":
      return "Connecting…";
    case "connected":
      return "Connected";
    case "reconnecting":
      return "Reconnecting…";
    case "ended":
      return "Call ended";
    case "room-full":
      return "This call already has two people.";
    case "link-ended":
      return "This call has ended.";
    case "not-found":
      return "This call link isn't valid.";
    case "error":
      return state.errorMessage ?? "Something went wrong.";
  }
}
