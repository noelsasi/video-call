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
