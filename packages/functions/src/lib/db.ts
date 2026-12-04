import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import {
  DynamoDBDocumentClient,
  GetCommand,
  QueryCommand,
  TransactWriteCommand,
} from "@aws-sdk/lib-dynamodb";
import { Resource } from "sst";

/**
 * Single-table layout:
 *   Room membership:   pk = ROOM#<roomId>       sk = CONN#<connectionId>
 *   Connection lookup: pk = CONN#<connectionId> sk = META   (roomId)
 * Every item carries `expiresAt` (TTL, 24h). Nothing else is stored.
 */
const TTL_SECONDS = 24 * 60 * 60;

export const ddb = DynamoDBDocumentClient.from(new DynamoDBClient({}));
const table = () => Resource.Connections.name;

const roomPk = (roomId: string) => `ROOM#${roomId}`;
const connPk = (connectionId: string) => `CONN#${connectionId}`;
const connSk = (connectionId: string) => `CONN#${connectionId}`;
const nowSeconds = () => Math.floor(Date.now() / 1000);

export async function addConnection(roomId: string, connectionId: string): Promise<void> {
  const expiresAt = nowSeconds() + TTL_SECONDS;
  await ddb.send(
    new TransactWriteCommand({
      TransactItems: [
        {
          Put: {
            TableName: table(),
            Item: { pk: roomPk(roomId), sk: connSk(connectionId), expiresAt },
          },
        },
        {
          Put: {
            TableName: table(),
            Item: { pk: connPk(connectionId), sk: "META", roomId, expiresAt },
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

export async function getRoomForConnection(connectionId: string): Promise<string | undefined> {
  const res = await ddb.send(
    new GetCommand({
      TableName: table(),
      Key: { pk: connPk(connectionId), sk: "META" },
      ConsistentRead: true,
    }),
  );
  const roomId = res.Item?.roomId;
  return typeof roomId === "string" ? roomId : undefined;
}
