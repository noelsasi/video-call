import type { APIGatewayProxyEventV2, APIGatewayProxyResultV2 } from "aws-lambda";
import { isValidRoomId } from "@video-call/core";
import { deleteRoom, getRoom } from "../lib/db";
import { isAdmin, json } from "../lib/http";
import { logError, logInfo } from "../lib/log";

/**
 * DELETE /rooms/:roomId — admin only. Removes an ended room from the list.
 * Open rooms must be ended first (409), so deleting can never cut off a live
 * call without the guest being told. The deleted link reads as "not valid".
 */
export async function handler(event: APIGatewayProxyEventV2): Promise<APIGatewayProxyResultV2> {
  if (!isAdmin(event)) return json(event, 401, { error: "Unauthorized" });
  const roomId = event.pathParameters?.roomId;
  if (!isValidRoomId(roomId)) return json(event, 404, { error: "Not found" });
  try {
    const room = await getRoom(roomId);
    if (!room) return json(event, 200, { status: "deleted" }); // already gone: idempotent
    if (room.status === "open")
      return json(event, 409, { error: "End the call before deleting it" });
    await deleteRoom(roomId);
    logInfo("DELETE /rooms/:id", roomId, { result: "deleted" });
    return json(event, 200, { status: "deleted" });
  } catch (err) {
    logError("DELETE /rooms/:id", err, roomId);
    return json(event, 500, { error: "Could not delete the call" });
  }
}
