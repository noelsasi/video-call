import type { APIGatewayProxyEventV2, APIGatewayProxyResultV2 } from "aws-lambda";
import type { HostTokenResponse } from "@video-call/core";
import { isValidRoomId } from "@video-call/core";
import { getRoom, setHostTokenHash } from "../lib/db";
import { isAdmin, json } from "../lib/http";
import { randomToken, sha256 } from "../lib/secrets";
import { logError, logInfo } from "../lib/log";

/**
 * POST /rooms/:roomId/host — admin only. Issues a new host token for an open
 * room, so the admin can host from a browser that didn't create the room.
 */
export async function handler(event: APIGatewayProxyEventV2): Promise<APIGatewayProxyResultV2> {
  if (!isAdmin(event)) return json(event, 401, { error: "Unauthorized" });
  const roomId = event.pathParameters?.roomId;
  if (!isValidRoomId(roomId)) return json(event, 404, { error: "Not found" });
  try {
    const room = await getRoom(roomId);
    if (!room) return json(event, 404, { error: "Not found" });
    if (room.status !== "open") return json(event, 410, { error: "This call has ended" });
    const hostToken = randomToken();
    await setHostTokenHash(roomId, sha256(hostToken));
    logInfo("POST /rooms/:id/host", roomId, { result: "issued" });
    return json(event, 200, { hostToken } satisfies HostTokenResponse);
  } catch (err) {
    logError("POST /rooms/:id/host", err, roomId);
    return json(event, 500, { error: "Could not issue host token" });
  }
}
