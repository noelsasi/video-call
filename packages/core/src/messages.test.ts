import { describe, expect, it } from "vitest";
import { isSignalPayload, parseServerMessage } from "./messages";

describe("messages", () => {
  it("isSignalPayload checks the type discriminator", () => {
    expect(isSignalPayload({ type: "offer", sdp: "x" })).toBe(true);
    expect(isSignalPayload({ type: "bye" })).toBe(true);
    expect(isSignalPayload({ type: "nope" })).toBe(false);
    expect(isSignalPayload(null)).toBe(false);
  });
  it("parseServerMessage tolerates junk", () => {
    expect(parseServerMessage('{"type":"pong"}')).toEqual({ type: "pong" });
    expect(parseServerMessage("not json")).toBeNull();
    expect(parseServerMessage("[]")).toBeNull();
  });
});
