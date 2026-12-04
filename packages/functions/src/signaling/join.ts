import type { APIGatewayProxyResultV2, APIGatewayProxyWebsocketEventV2 } from "aws-lambda";
import { getConnectionMeta, listRoom } from "../lib/db";
import { parseBody } from "../lib/body";
import { logError, logInfo } from "../lib/log";
import { managementClient, send } from "../lib/ws";

const ROUTE = "join";

/**
 * Sent by the client right after its socket opens.
 * - Tells the existing peer (if any) `peer-joined`; that peer becomes the offerer.
 * - Replies `joined` with the live peer count.
 * A `resume: true` join (socket reconnect during an active call) skips `peer-joined`
 * so the other side does not renegotiate a working media connection.
 */
export async function handler(
  event: APIGatewayProxyWebsocketEventV2,
): Promise<APIGatewayProxyResultV2> {
  const self = event.requestContext.connectionId;
  let roomId: string | undefined;
  try {
    const meta = await getConnectionMeta(self);
    const client = managementClient(event);
    if (!meta) {
      logInfo(ROUTE, undefined, { result: "unknown-connection" });
      return { statusCode: 400 };
    }
    roomId = meta.roomId;
    const resume = parseBody(event.body)?.resume === true;

    const others = (await listRoom(roomId)).filter((id) => id !== self);
    let live = 0;
    for (const id of others) {
      const delivered = resume ? true : await send(client, roomId, id, { type: "peer-joined" });
      if (delivered) live++;
    }

    await send(client, roomId, self, { type: "joined", peers: live + 1, role: meta.role });
    logInfo(ROUTE, roomId, { peers: live + 1, resume: resume ? 1 : 0, role: meta.role });
    return { statusCode: 200 };
  } catch (err) {
    logError(ROUTE, err, roomId);
    return { statusCode: 500 };
  }
}
