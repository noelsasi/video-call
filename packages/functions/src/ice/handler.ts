import type { APIGatewayProxyEventV2, APIGatewayProxyResultV2 } from "aws-lambda";
import type { IceResponse } from "@video-call/core";
import { Resource } from "sst";
import { CloudflareTurnProvider } from "./providers/cloudflare";
import type { TurnProvider } from "./providers/types";
import { logError, logInfo } from "../lib/log";
import { corsHeaders } from "../lib/cors";

const TTL_SECONDS = 2 * 60 * 60;
export const STUN_FALLBACK: IceResponse = {
  iceServers: [{ urls: "stun:stun.cloudflare.com:3478" }],
  relay: false,
};

function defaultProvider(): TurnProvider {
  return new CloudflareTurnProvider(
    Resource.CloudflareTurnKeyId.value,
    Resource.CloudflareTurnApiToken.value,
  );
}

export function createHandler(getProvider: () => TurnProvider = defaultProvider) {
  return async (
    event?: Pick<APIGatewayProxyEventV2, "headers">,
  ): Promise<APIGatewayProxyResultV2> => {
    let body: IceResponse;
    try {
      body = { iceServers: await getProvider().getIceServers(TTL_SECONDS), relay: true };
      logInfo("GET /ice", undefined, { relay: 1 });
    } catch (err) {
      logError("GET /ice", err);
      body = STUN_FALLBACK;
    }
    return {
      statusCode: 200,
      headers: {
        "Content-Type": "application/json",
        "Cache-Control": "no-store",
        ...corsHeaders(event?.headers?.origin),
      },
      body: JSON.stringify(body),
    };
  };
}

export const handler = createHandler();
