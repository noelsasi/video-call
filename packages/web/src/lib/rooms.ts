import type { CreateRoomResponse, RoomStatusResponse } from "@video-call/core";
import { config } from "./config";

const ADMIN_KEY = "video-call:admin-key";
const hostTokenKey = (roomId: string) => `video-call:host:${roomId}`;

export const adminKey = {
  get: () => localStorage.getItem(ADMIN_KEY) ?? "",
  set: (value: string) => localStorage.setItem(ADMIN_KEY, value),
  clear: () => localStorage.removeItem(ADMIN_KEY),
};

/** The host token for a room, kept only in this browser. Its presence marks the host. */
export const hostToken = {
  get: (roomId: string) => localStorage.getItem(hostTokenKey(roomId)) ?? "",
  set: (roomId: string, token: string) => localStorage.setItem(hostTokenKey(roomId), token),
  clear: (roomId: string) => localStorage.removeItem(hostTokenKey(roomId)),
};

export class AdminKeyError extends Error {}

/** Create a room as admin. Throws AdminKeyError on a bad key. */
export async function createRoom(key: string): Promise<CreateRoomResponse> {
  const res = await fetch(`${config.apiUrl}/rooms`, {
    method: "POST",
    headers: { "x-admin-key": key },
  });
  if (res.status === 401) throw new AdminKeyError("That admin key was not accepted.");
  if (!res.ok) throw new Error(`Could not create a room (${res.status}).`);
  return (await res.json()) as CreateRoomResponse;
}

/** Look up a room's status before connecting. Falls back to "open" if unreachable. */
export async function fetchRoomStatus(roomId: string): Promise<RoomStatusResponse> {
  try {
    const res = await fetch(`${config.apiUrl}/rooms/${encodeURIComponent(roomId)}`, {
      cache: "no-store",
    });
    if (!res.ok) throw new Error(String(res.status));
    return (await res.json()) as RoomStatusResponse;
  } catch {
    return { status: "open", full: false };
  }
}
