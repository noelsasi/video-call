import type { APIGatewayProxyEventV2, APIGatewayProxyResultV2 } from "aws-lambda";
import type { CreateRoomResponse } from "@video-call/core";
import { generateRoomId } from "@video-call/core";
import { Resource } from "sst";
import { createRoom } from "../lib/db";
import { randomToken, safeEqual, sha256 } from "../lib/secrets";
import { corsHeaders } from "../lib/cors";
import { logError, logInfo } from "../lib/log";

/**
 * POST /rooms — admin only. The caller proves they may create rooms with the
 * `x-admin-key` header. Returns a fresh room ID and a private host token; the
 * token's hash is stored, so only this caller can later act as the host.
 */
export async function handler(event: APIGatewayProxyEventV2): Promise<APIGatewayProxyResultV2> {
  const cors = corsHeaders(event.headers?.origin);
  const json = (statusCode: number, body: unknown) => ({
    statusCode,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store", ...cors },
    body: JSON.stringify(body),
  });

  const key = event.headers?.["x-admin-key"];
  if (!key || !safeEqual(key, Resource.AdminKey.value)) {
    logInfo("POST /rooms", undefined, { result: "unauthorized" });
    return json(401, { error: "Unauthorized" });
  }

  try {
    const roomId = generateRoomId();
    const hostToken = randomToken();
    await createRoom(roomId, sha256(hostToken));
    logInfo("POST /rooms", roomId, { result: "created" });
    return json(201, { roomId, hostToken } satisfies CreateRoomResponse);
  } catch (err) {
    logError("POST /rooms", err);
    return json(500, { error: "Could not create room" });
  }
}
