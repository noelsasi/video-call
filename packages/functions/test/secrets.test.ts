import { describe, expect, it } from "vitest";
import { randomToken, safeEqual, sha256 } from "../src/lib/secrets";

describe("secrets", () => {
  it("sha256 is stable and 64 hex chars", () => {
    expect(sha256("abc")).toBe(sha256("abc"));
    expect(sha256("abc")).toMatch(/^[0-9a-f]{64}$/);
  });

  it("randomToken is URL-safe and unique", () => {
    const a = randomToken();
    const b = randomToken();
    expect(a).not.toBe(b);
    expect(a).toMatch(/^[A-Za-z0-9_-]+$/);
  });

  it("safeEqual matches equal strings and rejects others (incl. different lengths)", () => {
    expect(safeEqual("secret", "secret")).toBe(true);
    expect(safeEqual("secret", "secreX")).toBe(false);
    expect(safeEqual("secret", "longer-secret")).toBe(false);
    expect(safeEqual("", "")).toBe(true);
  });
});
