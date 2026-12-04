import type { APIGatewayProxyResultV2, APIGatewayProxyWebsocketEventV2 } from "aws-lambda";
import { PostToConnectionCommand } from "@aws-sdk/client-apigatewaymanagementapi";
import { logError, logInfo } from "../lib/log";
import { managementClient } from "../lib/ws";

/** Unknown action: reply with an error and do nothing else. */
export async function handler(
  event: APIGatewayProxyWebsocketEventV2,
): Promise<APIGatewayProxyResultV2> {
  logInfo("$default");
  try {
    await managementClient(event).send(
      new PostToConnectionCommand({
        ConnectionId: event.requestContext.connectionId,
        Data: JSON.stringify({ type: "error", message: "Unknown action" }),
      }),
    );
  } catch (err) {
    logError("$default", err);
  }
  return { statusCode: 200 };
}
