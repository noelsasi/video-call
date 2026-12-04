import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import {
  DynamoDBDocumentClient,
  GetCommand,
  PutCommand,
  QueryCommand,
  TransactWriteCommand,
  UpdateCommand,
} from "@aws-sdk/lib-dynamodb";
import { Resource } from "sst";
import type { Role, RoomStatus } from "@video-call/core";

/**
 * Single-table layout:
 *   Room record:       pk = ROOM#<roomId>       sk = ROOM          (status, hostTokenHash)
 *   Room membership:   pk = ROOM#<roomId>       sk = CONN#<connId> (role)
 *   Connection lookup: pk = CONN#<connId>       sk = META          (roomId, role)
 * Every item carries `expiresAt` (TTL, 24h). Nothing else is stored.
 */
const TTL_SECONDS = 24 * 60 * 60;

export const ddb = DynamoDBDocumentClient.from(new DynamoDBClient({}));
const table = () => Resource.Connections.name;

const roomPk = (roomId: string) => `ROOM#${roomId}`;
const connPk = (connectionId: string) => `CONN#${connectionId}`;
const connSk = (connectionId: string) => `CONN#${connectionId}`;
const nowSeconds = () => Math.floor(Date.now() / 1000);

// ---- Room records ----

export interface Room {
  status: RoomStatus;
  hostTokenHash: string;
}

/** Create the room record. Fails if a room with this ID already exists. */
export async function createRoom(roomId: string, hostTokenHash: string): Promise<void> {
  await ddb.send(
    new PutCommand({
      TableName: table(),
      Item: {
        pk: roomPk(roomId),
        sk: "ROOM",
        status: "open" satisfies RoomStatus,
        hostTokenHash,
        expiresAt: nowSeconds() + TTL_SECONDS,
      },
      ConditionExpression: "attribute_not_exists(pk)",
    }),
  );
}

export async function getRoom(roomId: string): Promise<Room | undefined> {
  const res = await ddb.send(
    new GetCommand({
      TableName: table(),
      Key: { pk: roomPk(roomId), sk: "ROOM" },
      ConsistentRead: true,
    }),
  );
  const item = res.Item;
  if (!item || (item.status !== "open" && item.status !== "ended")) return undefined;
  return { status: item.status as RoomStatus, hostTokenHash: String(item.hostTokenHash ?? "") };
}

/** Mark the room ended. The link then stops working at $connect. */
export async function endRoom(roomId: string): Promise<void> {
  await ddb.send(
    new UpdateCommand({
      TableName: table(),
      Key: { pk: roomPk(roomId), sk: "ROOM" },
      UpdateExpression: "SET #s = :ended",
      ExpressionAttributeNames: { "#s": "status" },
      ExpressionAttributeValues: { ":ended": "ended" satisfies RoomStatus },
    }),
  );
}

// ---- Connections ----

export async function addConnection(
  roomId: string,
  connectionId: string,
  role: Role,
): Promise<void> {
  const expiresAt = nowSeconds() + TTL_SECONDS;
  await ddb.send(
    new TransactWriteCommand({
      TransactItems: [
        {
          Put: {
            TableName: table(),
            Item: { pk: roomPk(roomId), sk: connSk(connectionId), role, expiresAt },
          },
        },
        {
          Put: {
            TableName: table(),
            Item: { pk: connPk(connectionId), sk: "META", roomId, role, expiresAt },
          },
        },
      ],
    }),
  );
}

export async function removeConnection(roomId: string, connectionId: string): Promise<void> {
  await ddb.send(
    new TransactWriteCommand({
      TransactItems: [
        { Delete: { TableName: table(), Key: { pk: roomPk(roomId), sk: connSk(connectionId) } } },
        { Delete: { TableName: table(), Key: { pk: connPk(connectionId), sk: "META" } } },
      ],
    }),
  );
}

/** Connection IDs currently in the room (ignores items past TTL that DynamoDB hasn't reaped yet). */
export async function listRoom(roomId: string): Promise<string[]> {
  const res = await ddb.send(
    new QueryCommand({
      TableName: table(),
      KeyConditionExpression: "pk = :pk AND begins_with(sk, :prefix)",
      FilterExpression: "expiresAt > :now",
      ExpressionAttributeValues: {
        ":pk": roomPk(roomId),
        ":prefix": "CONN#",
        ":now": nowSeconds(),
      },
      ConsistentRead: true,
    }),
  );
  return (res.Items ?? []).map((item) => String(item.sk).slice("CONN#".length));
}

export interface ConnectionMeta {
  roomId: string;
  role: Role;
}

export async function getConnectionMeta(connectionId: string): Promise<ConnectionMeta | undefined> {
  const res = await ddb.send(
    new GetCommand({
      TableName: table(),
      Key: { pk: connPk(connectionId), sk: "META" },
      ConsistentRead: true,
    }),
  );
  const item = res.Item;
  if (typeof item?.roomId !== "string") return undefined;
  return { roomId: item.roomId, role: item.role === "host" ? "host" : "guest" };
}

/** Back-compat helper used where only the room ID is needed. */
export async function getRoomForConnection(connectionId: string): Promise<string | undefined> {
  return (await getConnectionMeta(connectionId))?.roomId;
}
