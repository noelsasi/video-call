import { describe, expect, it } from "vitest";
import { generateRoomId, isValidRoomId } from "./room";

describe("isValidRoomId", () => {
  it("accepts 16–64 chars of [A-Za-z0-9_-]", () => {
    expect(isValidRoomId("a".repeat(16))).toBe(true);
    expect(isValidRoomId("A-b_9".repeat(12) + "abcd")).toBe(true); // 64
  });
  it("rejects bad lengths, characters and types", () => {
    expect(isValidRoomId("a".repeat(15))).toBe(false);
    expect(isValidRoomId("a".repeat(65))).toBe(false);
    expect(isValidRoomId("a".repeat(15) + "!")).toBe(false);
    expect(isValidRoomId("a".repeat(15) + " ")).toBe(false);
    expect(isValidRoomId(undefined)).toBe(false);
    expect(isValidRoomId(123)).toBe(false);
  });
  it("generated IDs are valid", () => {
    expect(isValidRoomId(generateRoomId())).toBe(true);
  });
});
