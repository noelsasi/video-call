import type {
  CreateRoomResponse,
  HostTokenResponse,
  ListRoomsResponse,
  RoomStatusResponse,
  RoomSummary,
} from "@video-call/core";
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

export class AdminKeyError extends Error {
  constructor() {
    super("That host key was not accepted.");
  }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(`${config.apiUrl}${path}`, { cache: "no-store", ...init });
  if (res.status === 401) throw new AdminKeyError();
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(body.error ?? `Request failed (${res.status}).`);
  }
  return (await res.json()) as T;
}

const adminHeaders = (key: string) => ({ "x-admin-key": key });

/** Admin: list rooms (also how a key is verified). */
export async function listRooms(key: string): Promise<RoomSummary[]> {
  return (await request<ListRoomsResponse>("/rooms", { headers: adminHeaders(key) })).rooms;
}

/** Admin: create a room. Stores the host token so this browser can host it. */
export async function createRoom(key: string, label = ""): Promise<CreateRoomResponse> {
  const created = await request<CreateRoomResponse>("/rooms", {
    method: "POST",
    headers: { ...adminHeaders(key), "Content-Type": "application/json" },
    body: JSON.stringify({ label }),
  });
  hostToken.set(created.roomId, created.hostToken);
  return created;
}

/** Admin: make sure this browser can host a room (issues a token if it has none). */
export async function ensureHostToken(key: string, roomId: string): Promise<void> {
  if (hostToken.get(roomId)) return;
  const { hostToken: token } = await request<HostTokenResponse>(
    `/rooms/${encodeURIComponent(roomId)}/host`,
    { method: "POST", headers: adminHeaders(key) },
  );
  hostToken.set(roomId, token);
}

/**
 * End a room for good: as its host (host token) or as the admin. The link stops
 * working and anyone still connected is told the call ended.
 */
export async function endRoom(
  roomId: string,
  auth: { hostToken?: string; adminKey?: string },
): Promise<void> {
  const headers: Record<string, string> = {};
  if (auth.hostToken) headers["x-host-token"] = auth.hostToken;
  if (auth.adminKey) headers["x-admin-key"] = auth.adminKey;
  await request(`/rooms/${encodeURIComponent(roomId)}/end`, { method: "POST", headers });
}

/** Look up a room's status. Falls back to "open" if the service can't be reached. */
export async function fetchRoomStatus(roomId: string): Promise<RoomStatusResponse> {
  try {
    return await request<RoomStatusResponse>(`/rooms/${encodeURIComponent(roomId)}`);
  } catch {
    return { status: "open", full: false };
  }
}

/** Admin: remove an ended room from the list. Its link then reads as "not valid". */
export async function deleteRoom(key: string, roomId: string): Promise<void> {
  await request(`/rooms/${encodeURIComponent(roomId)}`, {
    method: "DELETE",
    headers: adminHeaders(key),
  });
}
