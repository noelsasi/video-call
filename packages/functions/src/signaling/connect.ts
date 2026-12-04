import type { APIGatewayProxyResultV2, APIGatewayProxyWebsocketEventV2 } from "aws-lambda";
import type { Role } from "@video-call/core";
import { MAX_PEERS, isValidRoomId } from "@video-call/core";
import { addConnection, getRoom, listRoom } from "../lib/db";
import { safeEqual, sha256 } from "../lib/secrets";
import { logError, logInfo } from "../lib/log";
import { managementClient, pruneIfGone } from "../lib/ws";

const ROUTE = "$connect";

// The $connect event carries query string parameters, but the WebSocket event type omits them.
type ConnectEvent = APIGatewayProxyWebsocketEventV2 & {
  queryStringParameters?: Record<string, string | undefined> | null;
};

export async function handler(event: ConnectEvent): Promise<APIGatewayProxyResultV2> {
  const roomId = event.queryStringParameters?.room;
  const hostToken = event.queryStringParameters?.host;
  if (!isValidRoomId(roomId)) {
    logInfo(ROUTE, undefined, { result: "invalid-room" });
    return { statusCode: 400, body: "Invalid room" };
  }

  try {
    // The room must exist and be open. Rooms are created only via POST /rooms
    // (admin only), so a made-up link can't be joined, and an ended room is dead.
    const room = await getRoom(roomId);
    if (!room || room.status !== "open") {
      logInfo(ROUTE, roomId, { result: room ? "room-ended" : "no-room" });
      return { statusCode: 403, body: "Room unavailable" };
    }

    // Role: a matching host token means host; a wrong token is refused outright;
    // no token means guest.
    let role: Role = "guest";
    if (hostToken) {
      if (!safeEqual(sha256(hostToken), room.hostTokenHash)) {
        logInfo(ROUTE, roomId, { result: "bad-host-token" });
        return { statusCode: 403, body: "Forbidden" };
      }
      role = "host";
    }

    let peers = await listRoom(roomId);
    if (peers.length >= MAX_PEERS) {
      // Before refusing, drop any members whose sockets died without a $disconnect.
      const client = managementClient(event);
      const gone = await Promise.all(peers.map((id) => pruneIfGone(client, roomId, id)));
      peers = peers.filter((_, i) => !gone[i]);
    }

    // NOTE: check-then-write is not atomic. If two people connect at exactly the same
    // moment to a room with one member, both may pass this check and the room briefly
    // holds three connections. That race is accepted to keep the design simple; the
    // third peer's offer/answer would just be ignored by the other two in practice.
    if (peers.length >= MAX_PEERS) {
      logInfo(ROUTE, roomId, { result: "room-full" });
      return { statusCode: 403, body: "Room full" };
    }

    await addConnection(roomId, event.requestContext.connectionId, role);
    logInfo(ROUTE, roomId, { result: "ok", role });
    return { statusCode: 200 };
  } catch (err) {
    logError(ROUTE, err, roomId);
    return { statusCode: 500 };
  }
}
