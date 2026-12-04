import type { APIGatewayProxyEventV2, APIGatewayProxyResultV2 } from "aws-lambda";
import type { RoomStatusResponse } from "@video-call/core";
import { MAX_PEERS, isValidRoomId } from "@video-call/core";
import { getRoom, listRoom } from "../lib/db";
import { json } from "../lib/http";
import { logError } from "../lib/log";

/**
 * GET /rooms/:roomId — public. A guest's browser calls this before connecting
 * (and after a failure) so it can show the right screen. Never reveals the label.
 */
export async function handler(event: APIGatewayProxyEventV2): Promise<APIGatewayProxyResultV2> {
  const reply = (body: RoomStatusResponse) => json(event, 200, body);
  const roomId = event.pathParameters?.roomId;
  if (!isValidRoomId(roomId)) return reply({ status: "not-found", full: false });

  try {
    const room = await getRoom(roomId);
    if (!room) return reply({ status: "not-found", full: false });
    if (room.status === "ended") return reply({ status: "ended", full: false });
    const full = (await listRoom(roomId)).length >= MAX_PEERS;
    return reply({ status: "open", full });
  } catch (err) {
    logError("GET /rooms/:roomId", err, roomId);
    // Let the client try to connect; $connect still enforces.
    return reply({ status: "open", full: false });
  }
}
