import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

export function sha256(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

/** A URL-safe random token (the host's proof that it created the room). */
export function randomToken(): string {
  return randomBytes(32).toString("base64url");
}

/**
 * Constant-time string compare. Hashing both sides first keeps the comparison
 * length-independent, so it never leaks the admin key's length.
 */
export function safeEqual(a: string, b: string): boolean {
  const ha = createHash("sha256").update(a).digest();
  const hb = createHash("sha256").update(b).digest();
  return timingSafeEqual(ha, hb);
}
