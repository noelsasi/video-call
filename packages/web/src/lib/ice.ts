import type { IceResponse } from "@video-call/core";
import { config } from "./config";

const STUN_ONLY: IceResponse = {
  iceServers: [{ urls: "stun:stun.cloudflare.com:3478" }],
  relay: false,
};

/** `reachable` is false when the backend could not be contacted at all. */
export async function fetchIceServers(): Promise<IceResponse & { reachable: boolean }> {
  try {
    const res = await fetch(`${config.apiUrl}/ice`, { cache: "no-store" });
    if (!res.ok) throw new Error(String(res.status));
    const body = (await res.json()) as IceResponse;
    return { ...body, reachable: true };
  } catch {
    return { ...STUN_ONLY, reachable: false };
  }
}
