import type { APIGatewayProxyResultV2, APIGatewayProxyWebsocketEventV2 } from "aws-lambda";
import { isSignalPayload } from "@video-call/core";
import { getRoomForConnection, listRoom } from "../lib/db";
import { parseBody } from "../lib/body";
import { logError, logInfo } from "../lib/log";
import { managementClient, send } from "../lib/ws";

const ROUTE = "signal";

/** Forward `payload` unchanged to the other connection in the room. Never logged. */
export async function handler(
  event: APIGatewayProxyWebsocketEventV2,
): Promise<APIGatewayProxyResultV2> {
  const self = event.requestContext.connectionId;
  let roomId: string | undefined;
  try {
    const client = managementClient(event);
    roomId = await getRoomForConnection(self);
    if (!roomId) {
      logInfo(ROUTE, undefined, { result: "unknown-connection" });
      return { statusCode: 400 };
    }

    const payload = parseBody(event.body)?.payload;
    if (!isSignalPayload(payload)) {
      await send(client, roomId, self, { type: "error", message: "Invalid signal payload" });
      return { statusCode: 400 };
    }

    const others = (await listRoom(roomId)).filter((id) => id !== self);
    for (const id of others) {
      await send(client, roomId, id, payload);
    }
    logInfo(ROUTE, roomId, { kind: payload.type, delivered: others.length });
    return { statusCode: 200 };
  } catch (err) {
    logError(ROUTE, err, roomId);
    return { statusCode: 500 };
  }
}
