import type { APIGatewayProxyResultV2, APIGatewayProxyWebsocketEventV2 } from "aws-lambda";
import { endRoom, getConnectionMeta, listRoom } from "../lib/db";
import { logError, logInfo } from "../lib/log";
import { managementClient, send } from "../lib/ws";

const ROUTE = "end";

/**
 * Host-only: end the call and expire the link. Marks the room ended (so the
 * link stops working at $connect), tells the guest `room-ended`, and lets the
 * sockets close. A guest sending this is ignored.
 */
export async function handler(
  event: APIGatewayProxyWebsocketEventV2,
): Promise<APIGatewayProxyResultV2> {
  const self = event.requestContext.connectionId;
  let roomId: string | undefined;
  try {
    const meta = await getConnectionMeta(self);
    if (!meta) return { statusCode: 400 };
    roomId = meta.roomId;
    if (meta.role !== "host") {
      logInfo(ROUTE, roomId, { result: "not-host" });
      return { statusCode: 403 };
    }

    await endRoom(roomId);
    const client = managementClient(event);
    const others = (await listRoom(roomId)).filter((id) => id !== self);
    for (const id of others) await send(client, roomId, id, { type: "room-ended" });
    logInfo(ROUTE, roomId, { notified: others.length });
    return { statusCode: 200 };
  } catch (err) {
    logError(ROUTE, err, roomId);
    return { statusCode: 500 };
  }
}
