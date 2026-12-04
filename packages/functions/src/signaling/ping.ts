import type { APIGatewayProxyResultV2, APIGatewayProxyWebsocketEventV2 } from "aws-lambda";
import { logError } from "../lib/log";
import { managementClient } from "../lib/ws";
import { PostToConnectionCommand } from "@aws-sdk/client-apigatewaymanagementapi";

/** Heartbeat. Keeps the socket under API Gateway's 10-minute idle timeout. */
export async function handler(
  event: APIGatewayProxyWebsocketEventV2,
): Promise<APIGatewayProxyResultV2> {
  try {
    await managementClient(event).send(
      new PostToConnectionCommand({
        ConnectionId: event.requestContext.connectionId,
        Data: JSON.stringify({ type: "pong" }),
      }),
    );
  } catch (err) {
    // The pinging socket itself vanished; $disconnect will clean up.
    logError("ping", err);
  }
  return { statusCode: 200 };
}
