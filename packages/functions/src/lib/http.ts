import type { APIGatewayProxyEventV2, APIGatewayProxyStructuredResultV2 } from "aws-lambda";
import { Resource } from "sst";
import { corsHeaders } from "./cors";
import { safeEqual } from "./secrets";

/** JSON response with no-store caching and CORS for the caller's origin. */
export function json(
  event: Pick<APIGatewayProxyEventV2, "headers">,
  statusCode: number,
  body: unknown,
): APIGatewayProxyStructuredResultV2 {
  return {
    statusCode,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
      ...corsHeaders(event.headers?.origin),
    },
    body: JSON.stringify(body),
  };
}

/** True when the request carries the admin key (constant-time compare). */
export function isAdmin(event: Pick<APIGatewayProxyEventV2, "headers">): boolean {
  const key = event.headers?.["x-admin-key"];
  return !!key && safeEqual(key, Resource.AdminKey.value);
}

/** Parse a JSON object body (handles API Gateway's base64 encoding); null otherwise. */
export function jsonBody(
  event: Pick<APIGatewayProxyEventV2, "body" | "isBase64Encoded">,
): Record<string, unknown> | null {
  if (!event.body) return null;
  try {
    const raw = event.isBase64Encoded
      ? Buffer.from(event.body, "base64").toString("utf8")
      : event.body;
    const v: unknown = JSON.parse(raw);
    return typeof v === "object" && v !== null && !Array.isArray(v)
      ? (v as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}
