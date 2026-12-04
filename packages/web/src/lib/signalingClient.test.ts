import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SignalingClient } from "./signalingClient";

class FakeWebSocket {
  static CONNECTING = 0;
  static OPEN = 1;
  static CLOSING = 2;
  static CLOSED = 3;
  static instances: FakeWebSocket[] = [];
  readyState = FakeWebSocket.CONNECTING;
  sent: unknown[] = [];
  onopen: (() => void) | null = null;
  onclose: (() => void) | null = null;
  onerror: (() => void) | null = null;
  onmessage: ((e: { data: string }) => void) | null = null;
  constructor(public url: string) {
    FakeWebSocket.instances.push(this);
  }
  send(data: string) {
    this.sent.push(JSON.parse(data));
  }
  close() {
    this.readyState = FakeWebSocket.CLOSED;
  }
  // test helpers
  open() {
    this.readyState = FakeWebSocket.OPEN;
    this.onopen?.();
  }
  drop() {
    this.readyState = FakeWebSocket.CLOSED;
    this.onerror?.();
    this.onclose?.();
  }
}

const last = () => FakeWebSocket.instances.at(-1)!;

beforeEach(() => {
  FakeWebSocket.instances = [];
  vi.stubGlobal("WebSocket", FakeWebSocket);
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function make() {
  const handlers = { onMessage: vi.fn(), onRejected: vi.fn() };
  const client = new SignalingClient("wss://x/$default", "room_abcdefghijkl1234", handlers);
  client.connect();
  return { client, handlers };
}

describe("SignalingClient", () => {
  it("connects with the room query and joins on open", () => {
    make();
    expect(last().url).toBe("wss://x/$default?room=room_abcdefghijkl1234");
    last().open();
    expect(last().sent).toEqual([{ action: "join", resume: false }]);
  });

  it("treats an error-only failure before open as rejected (once)", () => {
    const { handlers } = make();
    last().readyState = FakeWebSocket.CLOSED;
    last().onerror?.();
    expect(handlers.onRejected).toHaveBeenCalledTimes(1);
    last().onclose?.();
    expect(handlers.onRejected).toHaveBeenCalledTimes(1);
  });

  it("treats a close-only failure before open as rejected", () => {
    const { handlers } = make();
    last().readyState = FakeWebSocket.CLOSED;
    last().onclose?.();
    expect(handlers.onRejected).toHaveBeenCalledTimes(1);
  });

  it("reconnects with backoff after a mid-call drop and resumes", () => {
    const { handlers } = make();
    last().open();
    last().drop();
    expect(handlers.onRejected).not.toHaveBeenCalled();
    expect(FakeWebSocket.instances).toHaveLength(1);
    vi.advanceTimersByTime(1000);
    expect(FakeWebSocket.instances).toHaveLength(2);
    last().open();
    expect(last().sent).toEqual([{ action: "join", resume: true }]);
  });

  it("queues signals while disconnected and flushes after rejoin", () => {
    const { client } = make();
    last().open();
    last().drop();
    client.send({ action: "signal", payload: { type: "bye" } });
    client.send({ action: "ping" }); // pings are not queued
    vi.advanceTimersByTime(1000);
    last().open();
    expect(last().sent).toEqual([
      { action: "join", resume: true },
      { action: "signal", payload: { type: "bye" } },
    ]);
  });

  it("pings every 5 minutes", () => {
    make();
    last().open();
    vi.advanceTimersByTime(5 * 60 * 1000);
    expect(last().sent).toContainEqual({ action: "ping" });
  });

  it("does not reconnect after close()", () => {
    const { client, handlers } = make();
    last().open();
    client.close();
    last().onclose?.();
    vi.advanceTimersByTime(60_000);
    expect(FakeWebSocket.instances).toHaveLength(1);
    expect(handlers.onRejected).not.toHaveBeenCalled();
  });
});
