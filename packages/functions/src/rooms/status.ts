import type { APIGatewayProxyEventV2, APIGatewayProxyResultV2 } from "aws-lambda";
import type { RoomStatusResponse } from "@video-call/core";
import { MAX_PEERS, isValidRoomId } from "@video-call/core";
import { getRoom, listRoom } from "../lib/db";
import { corsHeaders } from "../lib/cors";
import { logError } from "../lib/log";

/**
 * GET /rooms/:roomId — public. A guest's browser calls this before connecting
 * so it can show a clear message (open / ended / not found / full).
 */
export async function handler(event: APIGatewayProxyEventV2): Promise<APIGatewayProxyResultV2> {
  const cors = corsHeaders(event.headers?.origin);
  const json = (body: RoomStatusResponse) => ({
    statusCode: 200,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store", ...cors },
    body: JSON.stringify(body),
  });

  const roomId = event.pathParameters?.roomId;
  if (!isValidRoomId(roomId)) return json({ status: "not-found", full: false });

  try {
    const room = await getRoom(roomId);
    if (!room || room.status === "ended") {
      return json({ status: room ? "ended" : "not-found", full: false });
    }
    const full = (await listRoom(roomId)).length >= MAX_PEERS;
    return json({ status: "open", full });
  } catch (err) {
    logError("GET /rooms/:roomId", err, roomId);
    // Fail open-ish: let the client try to connect; $connect still enforces.
    return json({ status: "open", full: false });
  }
}
