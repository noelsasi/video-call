import {
  ApiGatewayManagementApiClient,
  GetConnectionCommand,
  PostToConnectionCommand,
} from "@aws-sdk/client-apigatewaymanagementapi";
import type { APIGatewayProxyWebsocketEventV2 } from "aws-lambda";
import type { ServerMessage } from "@video-call/core";
import { removeConnection } from "./db";

const clients = new Map<string, ApiGatewayManagementApiClient>();

/** Management API client for a given endpoint (cached per endpoint). */
export function managementClientFor(endpoint: string): ApiGatewayManagementApiClient {
  let client = clients.get(endpoint);
  if (!client) {
    client = new ApiGatewayManagementApiClient({ endpoint });
    clients.set(endpoint, client);
  }
  return client;
}

/** Management API client for the API/stage that invoked this Lambda. */
export function managementClient(
  event: APIGatewayProxyWebsocketEventV2,
): ApiGatewayManagementApiClient {
  const { domainName, stage } = event.requestContext;
  return managementClientFor(`https://${domainName}/${stage}`);
}

export function isGoneError(err: unknown): boolean {
  return (
    typeof err === "object" &&
    err !== null &&
    ((err as { name?: string }).name === "GoneException" ||
      (err as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode === 410)
  );
}

/**
 * Post a message to a connection. If the connection is gone, delete its
 * items and return false instead of throwing.
 */
export async function send(
  client: ApiGatewayManagementApiClient,
  roomId: string,
  connectionId: string,
  message: ServerMessage,
): Promise<boolean> {
  try {
    await client.send(
      new PostToConnectionCommand({ ConnectionId: connectionId, Data: JSON.stringify(message) }),
    );
    return true;
  } catch (err) {
    if (isGoneError(err)) {
      await removeConnection(roomId, connectionId);
      return false;
    }
    throw err;
  }
}

/** True if the connection no longer exists (and cleans up its items). */
export async function pruneIfGone(
  client: ApiGatewayManagementApiClient,
  roomId: string,
  connectionId: string,
): Promise<boolean> {
  try {
    await client.send(new GetConnectionCommand({ ConnectionId: connectionId }));
    return false;
  } catch (err) {
    if (isGoneError(err)) {
      await removeConnection(roomId, connectionId);
      return true;
    }
    throw err;
  }
}
