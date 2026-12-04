/** Room IDs: 16–64 chars of [A-Za-z0-9_-]. Anything else is rejected. */
export const ROOM_ID_PATTERN = /^[A-Za-z0-9_-]{16,64}$/;

/** Exactly two people per call. */
export const MAX_PEERS = 2;

export function isValidRoomId(value: unknown): value is string {
  return typeof value === "string" && ROOM_ID_PATTERN.test(value);
}

/** 32 hex chars from crypto.randomUUID() with dashes removed. */
export function generateRoomId(): string {
  return crypto.randomUUID().replaceAll("-", "");
}
