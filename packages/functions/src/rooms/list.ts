import type { APIGatewayProxyEventV2, APIGatewayProxyResultV2 } from "aws-lambda";
import type { ListRoomsResponse, RoomSummary } from "@video-call/core";
import { listRoom, listRooms } from "../lib/db";
import { isAdmin, json } from "../lib/http";
import { logError } from "../lib/log";

/** GET /rooms — admin only. The admin's rooms, newest first, with live peer counts. */
export async function handler(event: APIGatewayProxyEventV2): Promise<APIGatewayProxyResultV2> {
  if (!isAdmin(event)) return json(event, 401, { error: "Unauthorized" });
  try {
    const rooms = await listRooms();
    const summaries = await Promise.all(
      rooms.map(async (r): Promise<RoomSummary> => ({
        roomId: r.roomId,
        label: r.label,
        status: r.status,
        createdAt: r.createdAt,
        endedAt: r.endedAt,
        peers: r.status === "open" ? (await listRoom(r.roomId)).length : 0,
      })),
    );
    return json(event, 200, { rooms: summaries } satisfies ListRoomsResponse);
  } catch (err) {
    logError("GET /rooms", err);
    return json(event, 500, { error: "Could not list rooms" });
  }
}
