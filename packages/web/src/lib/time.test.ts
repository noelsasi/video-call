import { describe, expect, it } from "vitest";
import { timeAgo } from "./time";

describe("timeAgo", () => {
  const now = 10_000_000_000;
  it.each([
    [0, "just now"],
    [30_000, "just now"],
    [60_000, "1 min ago"],
    [5 * 60_000, "5 min ago"],
    [90 * 60_000, "2 h ago"],
    [3 * 3_600_000, "3 h ago"],
    [48 * 3_600_000, "2 d ago"],
    [-5000, "just now"],
  ])("%s ms ago → %s", (delta, expected) => {
    expect(timeAgo(now - delta, now)).toBe(expected);
  });
});
