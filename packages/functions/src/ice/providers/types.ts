import type { IceServer } from "@video-call/core";

/**
 * A TURN provider mints short-lived relay credentials server-side.
 * Swap implementations (Kinesis Video Streams TURN, self-hosted coturn, …)
 * without touching the handler.
 */
export interface TurnProvider {
  getIceServers(ttlSeconds: number): Promise<IceServer[]>;
}
