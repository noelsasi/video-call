import { vi } from "vitest";
import {
  ApiGatewayManagementApiClient,
  GetConnectionCommand,
  GoneException,
  PostToConnectionCommand,
} from "@aws-sdk/client-apigatewaymanagementapi";
import { ConditionalCheckFailedException } from "@aws-sdk/client-dynamodb";
import {
  DeleteCommand,
  GetCommand,
  PutCommand,
  QueryCommand,
  TransactWriteCommand,
  UpdateCommand,
} from "@aws-sdk/lib-dynamodb";
import type { APIGatewayProxyWebsocketEventV2 } from "aws-lambda";
import type { Role, RoomStatus } from "@video-call/core";
import { ddb } from "../src/lib/db";

type Item = Record<string, unknown> & { pk: string; sk: string };

/** In-memory stand-in for the single DynamoDB table. */
export function installFakeTable() {
  const items = new Map<string, Item>();
  const k = (pk: unknown, sk: unknown) => `${String(pk)}|${String(sk)}`;
  const expiresAt = () => Math.floor(Date.now() / 1000) + 3600;

  vi.spyOn(ddb, "send").mockImplementation((async (cmd: unknown) => {
    if (cmd instanceof TransactWriteCommand) {
      for (const t of cmd.input.TransactItems ?? []) {
        if (t.Put) items.set(k(t.Put.Item!.pk, t.Put.Item!.sk), t.Put.Item as Item);
        if (t.Delete) items.delete(k(t.Delete.Key!.pk, t.Delete.Key!.sk));
      }
      return {};
    }
    if (cmd instanceof PutCommand) {
      const item = cmd.input.Item as Item;
      const key = k(item.pk, item.sk);
      if (cmd.input.ConditionExpression?.includes("attribute_not_exists") && items.has(key)) {
        throw new ConditionalCheckFailedException({ message: "exists", $metadata: {} });
      }
      items.set(key, item);
      return {};
    }
    if (cmd instanceof UpdateCommand) {
      // Supports the shapes db.ts uses: "SET a = :x, #b = :y" plus
      // "attribute_exists(pk)" or "#n = :v" conditions.
      const { Key, UpdateExpression, ConditionExpression } = cmd.input;
      const names = cmd.input.ExpressionAttributeNames ?? {};
      const values = cmd.input.ExpressionAttributeValues ?? {};
      const name = (n: string) => names[n] ?? n;
      const existing = items.get(k(Key!.pk, Key!.sk));
      const fail = () => {
        throw new ConditionalCheckFailedException({ message: "condition", $metadata: {} });
      };
      if (ConditionExpression === "attribute_exists(pk)" && !existing) fail();
      const eq = ConditionExpression?.match(/^(\S+) = (:\w+)$/);
      if (eq && (!existing || existing[name(eq[1]!)] !== values[eq[2]!])) fail();
      if (!existing) return {};
      for (const part of UpdateExpression!.replace(/^SET /, "").split(",")) {
        const [lhs, rhs] = part.split("=").map((x) => x.trim());
        existing[name(lhs!)] = values[rhs!];
      }
      return {};
    }
    if (cmd instanceof DeleteCommand) {
      const key = k(cmd.input.Key!.pk, cmd.input.Key!.sk);
      const existing = items.get(key);
      const names = cmd.input.ExpressionAttributeNames ?? {};
      const values = cmd.input.ExpressionAttributeValues ?? {};
      const eq = cmd.input.ConditionExpression?.match(/^(\S+) = (:\w+)$/);
      if (eq && (!existing || existing[names[eq[1]!] ?? eq[1]!] !== values[eq[2]!])) {
        throw new ConditionalCheckFailedException({ message: "condition", $metadata: {} });
      }
      items.delete(key);
      return {};
    }
    if (cmd instanceof GetCommand) {
      return { Item: items.get(k(cmd.input.Key!.pk, cmd.input.Key!.sk)) };
    }
    if (cmd instanceof QueryCommand) {
      const v = cmd.input.ExpressionAttributeValues!;
      if (cmd.input.IndexName) {
        // The ByCreated index: rooms by gsi1pk, newest first.
        const Items = [...items.values()]
          .filter((i) => i.gsi1pk === v[":pk"] && Number(i.expiresAt) > Number(v[":now"]))
          .sort((a, b) => Number(b.createdAt) - Number(a.createdAt));
        return { Items };
      }
      const Items = [...items.values()].filter(
        (i) =>
          i.pk === v[":pk"] &&
          i.sk.startsWith(String(v[":prefix"])) &&
          Number(i.expiresAt) > Number(v[":now"]),
      );
      return { Items };
    }
    throw new Error(`Unexpected DynamoDB command ${(cmd as object).constructor.name}`);
  }) as never);

  return {
    items,
    /** Create the ROOM record. */
    seedRoom(
      roomId: string,
      opts: {
        status?: RoomStatus;
        hostTokenHash?: string;
        label?: string;
        createdAt?: number;
      } = {},
    ) {
      items.set(k(`ROOM#${roomId}`, "ROOM"), {
        pk: `ROOM#${roomId}`,
        sk: "ROOM",
        gsi1pk: "ROOMS",
        status: opts.status ?? "open",
        hostTokenHash: opts.hostTokenHash ?? "",
        label: opts.label ?? "",
        createdAt: opts.createdAt ?? Date.now(),
        expiresAt: expiresAt(),
      });
    },
    /** Add a connection to a room (membership + lookup items). */
    seed(roomId: string, connectionId: string, role: Role = "guest") {
      items.set(k(`ROOM#${roomId}`, `CONN#${connectionId}`), {
        pk: `ROOM#${roomId}`,
        sk: `CONN#${connectionId}`,
        role,
        expiresAt: expiresAt(),
      });
      items.set(k(`CONN#${connectionId}`, "META"), {
        pk: `CONN#${connectionId}`,
        sk: "META",
        roomId,
        role,
        expiresAt: expiresAt(),
      });
    },
    room(roomId: string) {
      return items.get(k(`ROOM#${roomId}`, "ROOM"));
    },
    roomMembers(roomId: string) {
      return [...items.values()]
        .filter((i) => i.pk === `ROOM#${roomId}` && i.sk.startsWith("CONN#"))
        .map((i) => i.sk.slice(5))
        .sort();
    },
  };
}

/** Stand-in for the API Gateway Management API. Connections not in `live` are Gone. */
export function installFakeSockets(live: Iterable<string>) {
  const alive = new Set(live);
  const posts: { to: string; data: unknown }[] = [];
  const gone = () => new GoneException({ message: "Gone", $metadata: { httpStatusCode: 410 } });

  vi.spyOn(ApiGatewayManagementApiClient.prototype, "send").mockImplementation((async (
    cmd: unknown,
  ) => {
    if (cmd instanceof PostToConnectionCommand) {
      const id = cmd.input.ConnectionId!;
      if (!alive.has(id)) throw gone();
      posts.push({ to: id, data: JSON.parse(String(cmd.input.Data)) });
      return {};
    }
    if (cmd instanceof GetConnectionCommand) {
      if (!alive.has(cmd.input.ConnectionId!)) throw gone();
      return {};
    }
    throw new Error("Unexpected management API command");
  }) as never);

  return { posts, alive };
}

export function wsEvent(
  connectionId: string,
  opts: { body?: unknown; room?: string; host?: string; routeKey?: string } = {},
) {
  const qs: Record<string, string> = {};
  if (opts.room !== undefined) qs.room = opts.room;
  if (opts.host !== undefined) qs.host = opts.host;
  return {
    requestContext: {
      connectionId,
      domainName: "abc.execute-api.ap-south-1.amazonaws.com",
      stage: "test",
      routeKey: opts.routeKey ?? "$default",
    },
    body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
    queryStringParameters: opts.room === undefined && opts.host === undefined ? undefined : qs,
    isBase64Encoded: false,
  } as unknown as APIGatewayProxyWebsocketEventV2 & {
    queryStringParameters?: Record<string, string>;
  };
}

/** Minimal HTTP (APIGatewayProxyEventV2) event for the room/ICE handlers. */
export function httpEvent(
  opts: {
    headers?: Record<string, string>;
    pathParameters?: Record<string, string>;
    origin?: string;
    body?: unknown;
  } = {},
) {
  const headers = { ...(opts.headers ?? {}) };
  if (opts.origin) headers.origin = opts.origin;
  return {
    headers,
    pathParameters: opts.pathParameters,
    body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
    requestContext: { http: { method: "GET" } },
    isBase64Encoded: false,
  } as never;
}
