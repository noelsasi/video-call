import type { APIGatewayProxyResultV2, APIGatewayProxyWebsocketEventV2 } from "aws-lambda";
import { getRoomForConnection, listRoom, removeConnection } from "../lib/db";
import { logError, logInfo } from "../lib/log";
import { managementClient, send } from "../lib/ws";

const ROUTE = "$disconnect";

/** Delete this connection's items and tell the other peer `peer-left`. */
export async function handler(
  event: APIGatewayProxyWebsocketEventV2,
): Promise<APIGatewayProxyResultV2> {
  const self = event.requestContext.connectionId;
  let roomId: string | undefined;
  try {
    roomId = await getRoomForConnection(self);
    if (!roomId) return { statusCode: 200 };

    await removeConnection(roomId, self);
    const client = managementClient(event);
    const others = (await listRoom(roomId)).filter((id) => id !== self);
    for (const id of others) {
      await send(client, roomId, id, { type: "peer-left" });
    }
    logInfo(ROUTE, roomId, { notified: others.length });
  } catch (err) {
    logError(ROUTE, err, roomId);
  }
  return { statusCode: 200 };
}
