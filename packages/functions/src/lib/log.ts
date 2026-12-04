import { createHash } from "node:crypto";

/**
 * Structured logging that never includes message bodies.
 * SDP and ICE candidates contain IP addresses, so we log only the route,
 * a short hash of the room ID, and errors.
 */
export function roomHash(roomId: string | undefined): string | undefined {
  return roomId ? createHash("sha256").update(roomId).digest("hex").slice(0, 12) : undefined;
}

export function logInfo(route: string, roomId?: string, extra?: Record<string, string | number>) {
  console.log(JSON.stringify({ level: "info", route, room: roomHash(roomId), ...extra }));
}

export function logError(route: string, err: unknown, roomId?: string) {
  const e =
    err instanceof Error ? { name: err.name, message: err.message } : { message: String(err) };
  console.error(JSON.stringify({ level: "error", route, room: roomHash(roomId), error: e }));
}
