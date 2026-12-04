import type { APIGatewayProxyEventV2, APIGatewayProxyResultV2 } from "aws-lambda";
import type { CreateRoomResponse } from "@video-call/core";
import { MAX_ROOM_LABEL, generateRoomId } from "@video-call/core";
import { createRoom } from "../lib/db";
import { isAdmin, json, jsonBody } from "../lib/http";
import { randomToken, sha256 } from "../lib/secrets";
import { logError, logInfo } from "../lib/log";

/**
 * POST /rooms — admin only (x-admin-key). Body: { label? }.
 * Returns a fresh room ID and a private host token; only the token's hash is stored.
 */
export async function handler(event: APIGatewayProxyEventV2): Promise<APIGatewayProxyResultV2> {
  if (!isAdmin(event)) {
    logInfo("POST /rooms", undefined, { result: "unauthorized" });
    return json(event, 401, { error: "Unauthorized" });
  }
  const rawLabel = jsonBody(event)?.label;
  const label = typeof rawLabel === "string" ? rawLabel.trim().slice(0, MAX_ROOM_LABEL) : "";

  try {
    const roomId = generateRoomId();
    const hostToken = randomToken();
    await createRoom(roomId, sha256(hostToken), label);
    logInfo("POST /rooms", roomId, { result: "created" });
    return json(event, 201, { roomId, hostToken } satisfies CreateRoomResponse);
  } catch (err) {
    logError("POST /rooms", err);
    return json(event, 500, { error: "Could not create room" });
  }
}
