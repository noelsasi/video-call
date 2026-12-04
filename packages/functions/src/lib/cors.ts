/**
 * CORS for the HTTP API, answered by the Lambda so only our own site's
 * origin (plus localhost in dev stages) can read TURN credentials from a browser.
 * ALLOWED_ORIGINS is a comma-separated list injected by sst.config.ts.
 */
export function corsHeaders(
  origin: string | undefined,
  allowed = process.env.ALLOWED_ORIGINS ?? "",
): Record<string, string> {
  const list = allowed
    .split(",")
    .map((o) => o.trim())
    .filter(Boolean);
  if (!origin || !list.includes(origin)) return { Vary: "Origin" };
  return { "Access-Control-Allow-Origin": origin, Vary: "Origin" };
}

/**
 * Headers for a CORS preflight (OPTIONS) response. Needed because POST /rooms
 * sends a custom `x-admin-key` header, which triggers a preflight.
 */
export function preflightHeaders(
  origin: string | undefined,
  allowed = process.env.ALLOWED_ORIGINS ?? "",
): Record<string, string> {
  const base = corsHeaders(origin, allowed);
  if (!base["Access-Control-Allow-Origin"]) return base; // disallowed origin: no CORS grant
  return {
    ...base,
    "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
    "Access-Control-Allow-Headers": "content-type, x-admin-key, x-host-token",
    "Access-Control-Max-Age": "600",
  };
}
