import { describe, expect, it } from "vitest";
import {
  callReducer,
  initialCallState,
  statusText,
  type CallEvent,
  type CallState,
  type CallStatus,
} from "./callMachine";

const at = (status: CallStatus): CallState => ({ status });
const run = (events: CallEvent[], from = initialCallState) => events.reduce(callReducer, from);

describe("call state machine", () => {
  it("happy path: idle → … → connected → ended", () => {
    const s = run([
      { type: "JOIN" },
      { type: "MEDIA_GRANTED" },
      { type: "PEER_PRESENT" },
      { type: "PC_CONNECTED" },
      { type: "HANG_UP", seconds: 42 },
    ]);
    expect(s).toEqual({ status: "ended", endedAfterSeconds: 42 });
  });

  it("media denied, then try again", () => {
    const denied = run([{ type: "JOIN" }, { type: "MEDIA_DENIED" }]);
    expect(denied.status).toBe("media-denied");
    expect(callReducer(denied, { type: "JOIN" }).status).toBe("requesting-media");
  });

  it("connected ⇄ reconnecting", () => {
    const r = callReducer(at("connected"), { type: "PC_INTERRUPTED" });
    expect(r.status).toBe("reconnecting");
    expect(callReducer(r, { type: "PC_CONNECTED" }).status).toBe("connected");
  });

  it("peer leaving resets to waiting-for-peer", () => {
    expect(callReducer(at("connecting"), { type: "PEER_LEFT" }).status).toBe("waiting-for-peer");
    expect(callReducer(at("reconnecting"), { type: "PEER_LEFT" }).status).toBe("waiting-for-peer");
  });

  it("a rejoining peer moves a connected call back to connecting", () => {
    expect(callReducer(at("connected"), { type: "PEER_PRESENT" }).status).toBe("connecting");
  });

  it("room full is terminal", () => {
    const full = callReducer(at("waiting-for-peer"), { type: "ROOM_FULL" });
    expect(full.status).toBe("room-full");
    for (const e of [
      { type: "JOIN" },
      { type: "PEER_PRESENT" },
      { type: "FAIL", message: "x" },
    ] as CallEvent[]) {
      expect(callReducer(full, e)).toBe(full);
    }
  });

  it("ended is terminal", () => {
    const ended = at("ended");
    expect(callReducer(ended, { type: "PC_CONNECTED" })).toBe(ended);
    expect(callReducer(ended, { type: "FAIL", message: "x" })).toBe(ended);
    expect(callReducer(ended, { type: "JOIN" })).toBe(ended);
  });

  it("error carries a message and allows retry", () => {
    const err = callReducer(at("reconnecting"), {
      type: "FAIL",
      message: "The connection was lost.",
    });
    expect(err).toEqual({ status: "error", errorMessage: "The connection was lost." });
    expect(statusText(err)).toBe("The connection was lost.");
    expect(callReducer(err, { type: "JOIN" }).status).toBe("requesting-media");
  });

  it("ignores events that make no sense in the current state", () => {
    const idle = initialCallState;
    expect(callReducer(idle, { type: "PC_CONNECTED" })).toBe(idle);
    expect(callReducer(idle, { type: "HANG_UP", seconds: 1 })).toBe(idle);
    expect(callReducer(at("connecting"), { type: "PC_INTERRUPTED" }).status).toBe("connecting");
  });

  it("every state has friendly text", () => {
    const all: CallStatus[] = [
      "idle",
      "requesting-media",
      "media-denied",
      "waiting-for-peer",
      "connecting",
      "connected",
      "reconnecting",
      "ended",
      "room-full",
      "error",
    ];
    for (const s of all) expect(statusText(at(s)).length).toBeGreaterThan(3);
    expect(statusText(at("room-full"))).toBe("This call already has two people.");
    expect(statusText(at("reconnecting"))).toBe("Reconnecting…");
  });
});
