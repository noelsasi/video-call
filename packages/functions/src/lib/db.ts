import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import {
  DeleteCommand,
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
 *   Room record:       pk = ROOM#<roomId>  sk = ROOM          (status, hostTokenHash, label,
 *                                                              createdAt, endedAt, gsi1pk)
 *   Room membership:   pk = ROOM#<roomId>  sk = CONN#<connId> (role)
 *   Connection lookup: pk = CONN#<connId>  sk = META          (roomId, role)
 * Room records also carry gsi1pk = "ROOMS" so the admin's list is one query on
 * the ByCreated index (newest first). Every item carries `expiresAt` (TTL, 24h).
 */
const TTL_SECONDS = 24 * 60 * 60;
export const ROOMS_INDEX = "ByCreated";
const ROOMS_GSI_PK = "ROOMS";

export const ddb = DynamoDBDocumentClient.from(new DynamoDBClient({}));
const table = () => Resource.Connections.name;

const roomPk = (roomId: string) => `ROOM#${roomId}`;
const connPk = (connectionId: string) => `CONN#${connectionId}`;
const connSk = (connectionId: string) => `CONN#${connectionId}`;
const nowSeconds = () => Math.floor(Date.now() / 1000);

// ---- Room records ----

export interface Room {
  roomId: string;
  status: Exclude<RoomStatus, "not-found">;
  hostTokenHash: string;
  label: string;
  createdAt: number;
  endedAt?: number;
}

function toRoom(item: Record<string, unknown> | undefined): Room | undefined {
  if (!item || (item.status !== "open" && item.status !== "ended")) return undefined;
  return {
    roomId: String(item.pk).slice("ROOM#".length),
    status: item.status,
    hostTokenHash: String(item.hostTokenHash ?? ""),
    label: typeof item.label === "string" ? item.label : "",
    createdAt: Number(item.createdAt ?? 0),
    endedAt: typeof item.endedAt === "number" ? item.endedAt : undefined,
  };
}

/** Create the room record. Fails if a room with this ID already exists. */
export async function createRoom(roomId: string, hostTokenHash: string, label = ""): Promise<void> {
  await ddb.send(
    new PutCommand({
      TableName: table(),
      Item: {
        pk: roomPk(roomId),
        sk: "ROOM",
        gsi1pk: ROOMS_GSI_PK,
        status: "open" satisfies RoomStatus,
        hostTokenHash,
        label,
        createdAt: Date.now(),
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
  return toRoom(res.Item);
}

/** The admin's rooms, newest first (rooms vanish after their 24h TTL). */
export async function listRooms(limit = 50): Promise<Room[]> {
  const res = await ddb.send(
    new QueryCommand({
      TableName: table(),
      IndexName: ROOMS_INDEX,
      KeyConditionExpression: "gsi1pk = :pk",
      FilterExpression: "expiresAt > :now",
      ExpressionAttributeValues: { ":pk": ROOMS_GSI_PK, ":now": nowSeconds() },
      ScanIndexForward: false,
      Limit: limit,
    }),
  );
  return (res.Items ?? []).map((i) => toRoom(i)).filter((r): r is Room => !!r);
}

/** Mark the room ended. The link then stops working at $connect, permanently. */
export async function endRoom(roomId: string): Promise<void> {
  await ddb.send(
    new UpdateCommand({
      TableName: table(),
      Key: { pk: roomPk(roomId), sk: "ROOM" },
      UpdateExpression: "SET #s = :ended, endedAt = :at",
      ConditionExpression: "attribute_exists(pk)",
      ExpressionAttributeNames: { "#s": "status" },
      ExpressionAttributeValues: { ":ended": "ended" satisfies RoomStatus, ":at": Date.now() },
    }),
  );
}

/** Replace the host token of an open room (lets the admin host from any device). */
export async function setHostTokenHash(roomId: string, hostTokenHash: string): Promise<void> {
  await ddb.send(
    new UpdateCommand({
      TableName: table(),
      Key: { pk: roomPk(roomId), sk: "ROOM" },
      UpdateExpression: "SET hostTokenHash = :h",
      ConditionExpression: "#s = :open",
      ExpressionAttributeNames: { "#s": "status" },
      ExpressionAttributeValues: { ":h": hostTokenHash, ":open": "open" satisfies RoomStatus },
    }),
  );
}

/** Delete an ended room's record. Fails (conditional check) if the room is still open. */
export async function deleteRoom(roomId: string): Promise<void> {
  await ddb.send(
    new DeleteCommand({
      TableName: table(),
      Key: { pk: roomPk(roomId), sk: "ROOM" },
      ConditionExpression: "#s = :ended",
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
