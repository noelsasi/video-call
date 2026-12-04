import type { APIGatewayProxyEventV2, APIGatewayProxyResultV2 } from "aws-lambda";
import { isValidRoomId } from "@video-call/core";
import { Resource } from "sst";
import { endRoom, getRoom, listRoom } from "../lib/db";
import { isAdmin, json } from "../lib/http";
import { safeEqual, sha256 } from "../lib/secrets";
import { managementClientFor, send } from "../lib/ws";
import { logError, logInfo } from "../lib/log";

/**
 * POST /rooms/:roomId/end — the host (x-host-token) or the admin (x-admin-key).
 * Marks the room ended for good, then tells everyone still connected `room-ended`.
 *
 * This is HTTP rather than a WebSocket action on purpose: the host waits for the
 * response before closing its socket, so ending can never race with $disconnect.
 */
export async function handler(event: APIGatewayProxyEventV2): Promise<APIGatewayProxyResultV2> {
  const roomId = event.pathParameters?.roomId;
  if (!isValidRoomId(roomId)) return json(event, 404, { error: "Not found" });

  try {
    const room = await getRoom(roomId);
    if (!room) return json(event, 404, { error: "Not found" });

    const hostToken = event.headers?.["x-host-token"];
    const isHost = !!hostToken && safeEqual(sha256(hostToken), room.hostTokenHash);
    if (!isHost && !isAdmin(event)) {
      logInfo("POST /rooms/:id/end", roomId, { result: "unauthorized" });
      return json(event, 401, { error: "Unauthorized" });
    }

    // Idempotent: ending an ended room just succeeds.
    if (room.status === "open") await endRoom(roomId);

    const client = managementClientFor(Resource.Signaling.managementEndpoint);
    const members = await listRoom(roomId);
    for (const id of members) await send(client, roomId, id, { type: "room-ended" });

    logInfo("POST /rooms/:id/end", roomId, { notified: members.length });
    return json(event, 200, { status: "ended" });
  } catch (err) {
    logError("POST /rooms/:id/end", err, roomId);
    return json(event, 500, { error: "Could not end the call" });
  }
}
