import type { IceServer } from "@video-call/core";
import type { TurnProvider } from "./types";

const ENDPOINT = "https://rtc.live.cloudflare.com/v1/turn/keys";

/**
 * Cloudflare Realtime TURN.
 * POST /v1/turn/keys/{keyId}/credentials/generate-ice-servers  { ttl }
 * → 201 { iceServers: RTCIceServer[] }
 */
export class CloudflareTurnProvider implements TurnProvider {
  constructor(
    private readonly keyId: string,
    private readonly apiToken: string,
    private readonly fetchImpl: typeof fetch = fetch,
    private readonly timeoutMs = 3000,
  ) {}

  async getIceServers(ttlSeconds: number): Promise<IceServer[]> {
    const res = await this.fetchImpl(
      `${ENDPOINT}/${encodeURIComponent(this.keyId)}/credentials/generate-ice-servers`,
      {
        method: "POST",
        headers: { Authorization: `Bearer ${this.apiToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({ ttl: ttlSeconds }),
        signal: AbortSignal.timeout(this.timeoutMs),
      },
    );
    if (!res.ok) throw new Error(`Cloudflare TURN responded ${res.status}`);

    const data = (await res.json()) as { iceServers?: unknown };
    if (!Array.isArray(data.iceServers) || data.iceServers.length === 0) {
      throw new Error("Cloudflare TURN returned no iceServers");
    }
    return (data.iceServers as IceServer[]).map(dropPort53);
  }
}

/** Browsers block port 53; drop any such URLs defensively so ICE doesn't stall on them. */
function dropPort53(server: IceServer): IceServer {
  const urls = (Array.isArray(server.urls) ? server.urls : [server.urls]).filter(
    (u) => !/:53(\?|$)/.test(u),
  );
  return { ...server, urls };
}
