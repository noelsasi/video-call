import type { APIGatewayProxyEventV2, APIGatewayProxyResultV2 } from "aws-lambda";
import { preflightHeaders } from "../lib/cors";

/** Answers CORS preflight (OPTIONS) for the HTTP API's routes. */
export async function handler(event: APIGatewayProxyEventV2): Promise<APIGatewayProxyResultV2> {
  return { statusCode: 204, headers: preflightHeaders(event.headers?.origin) };
}
