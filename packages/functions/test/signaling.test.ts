import { beforeEach, describe, expect, it, vi } from "vitest";
import { handler as connect } from "../src/signaling/connect";
import { handler as join } from "../src/signaling/join";
import { handler as signal } from "../src/signaling/signal";
import { handler as disconnect } from "../src/signaling/disconnect";
import { handler as end } from "../src/signaling/end";
import { handler as ping } from "../src/signaling/ping";
import { handler as fallback } from "../src/signaling/default";
import { sha256 } from "../src/lib/secrets";
import { installFakeSockets, installFakeTable, wsEvent } from "./fakes";

const ROOM = "room_abcdefghijkl1234";
const HOST_TOKEN = "host-secret-token";
const HOST_HASH = sha256(HOST_TOKEN);

let logs: string[];
beforeEach(() => {
  logs = [];
  const capture = (...a: unknown[]) => void logs.push(a.map(String).join(" "));
  vi.spyOn(console, "log").mockImplementation(capture);
  vi.spyOn(console, "error").mockImplementation(capture);
});

describe("$connect", () => {
  it("accepts a guest into an open room and writes both items", async () => {
    const db = installFakeTable();
    installFakeSockets([]);
    db.seedRoom(ROOM, { hostTokenHash: HOST_HASH });
    const res = await connect(wsEvent("A", { room: ROOM }));
    expect(res).toMatchObject({ statusCode: 200 });
    expect(db.roomMembers(ROOM)).toEqual(["A"]);
    expect(db.items.get("CONN#A|META")).toMatchObject({ roomId: ROOM, role: "guest" });
  });

  it("accepts the host when the token matches and records role host", async () => {
    const db = installFakeTable();
    installFakeSockets([]);
    db.seedRoom(ROOM, { hostTokenHash: HOST_HASH });
    const res = await connect(wsEvent("A", { room: ROOM, host: HOST_TOKEN }));
    expect(res).toMatchObject({ statusCode: 200 });
    expect(db.items.get("CONN#A|META")).toMatchObject({ role: "host" });
  });

  it("rejects a wrong host token", async () => {
    const db = installFakeTable();
    installFakeSockets([]);
    db.seedRoom(ROOM, { hostTokenHash: HOST_HASH });
    const res = await connect(wsEvent("A", { room: ROOM, host: "wrong" }));
    expect(res).toMatchObject({ statusCode: 403 });
    expect(db.items.size).toBe(1); // only the room record
  });

  it("rejects a room that was never created", async () => {
    const db = installFakeTable();
    installFakeSockets([]);
    const res = await connect(wsEvent("A", { room: ROOM }));
    expect(res).toMatchObject({ statusCode: 403 });
    expect(db.items.size).toBe(0);
  });

  it("rejects an ended room", async () => {
    const db = installFakeTable();
    installFakeSockets([]);
    db.seedRoom(ROOM, { status: "ended", hostTokenHash: HOST_HASH });
    const res = await connect(wsEvent("A", { room: ROOM }));
    expect(res).toMatchObject({ statusCode: 403 });
    expect(db.roomMembers(ROOM)).toEqual([]);
  });

  it.each([undefined, "short", "a".repeat(65), "bad room id with spaces!!"])(
    "rejects invalid room id %s",
    async (room) => {
      const db = installFakeTable();
      installFakeSockets([]);
      const res = await connect(wsEvent("A", { room }));
      expect(res).toMatchObject({ statusCode: 400 });
      expect(db.items.size).toBe(0);
    },
  );

  it("rejects a third person with 403", async () => {
    const db = installFakeTable();
    installFakeSockets(["A", "B"]);
    db.seedRoom(ROOM, { hostTokenHash: HOST_HASH });
    db.seed(ROOM, "A", "host");
    db.seed(ROOM, "B");
    const res = await connect(wsEvent("C", { room: ROOM }));
    expect(res).toMatchObject({ statusCode: 403 });
    expect(db.roomMembers(ROOM)).toEqual(["A", "B"]);
  });

  it("prunes stale (Gone) members before deciding the room is full", async () => {
    const db = installFakeTable();
    installFakeSockets(["A"]); // B is gone
    db.seedRoom(ROOM, { hostTokenHash: HOST_HASH });
    db.seed(ROOM, "A", "host");
    db.seed(ROOM, "B");
    const res = await connect(wsEvent("C", { room: ROOM }));
    expect(res).toMatchObject({ statusCode: 200 });
    expect(db.roomMembers(ROOM)).toEqual(["A", "C"]);
    expect(db.items.has("CONN#B|META")).toBe(false);
  });
});

describe("join", () => {
  it("first peer gets joined:1 with its role and nobody else is notified", async () => {
    const db = installFakeTable();
    const ws = installFakeSockets(["A"]);
    db.seed(ROOM, "A", "host");
    await join(wsEvent("A", { body: { action: "join" } }));
    expect(ws.posts).toEqual([{ to: "A", data: { type: "joined", peers: 1, role: "host" } }]);
  });

  it("notifies the existing peer and replies joined:2 with the guest's role", async () => {
    const db = installFakeTable();
    const ws = installFakeSockets(["A", "B"]);
    db.seed(ROOM, "A", "host");
    db.seed(ROOM, "B", "guest");
    await join(wsEvent("B", { body: { action: "join" } }));
    expect(ws.posts).toEqual([
      { to: "A", data: { type: "peer-joined" } },
      { to: "B", data: { type: "joined", peers: 2, role: "guest" } },
    ]);
  });

  it("resume join does not notify the other peer", async () => {
    const db = installFakeTable();
    const ws = installFakeSockets(["A", "B"]);
    db.seed(ROOM, "A", "host");
    db.seed(ROOM, "B");
    await join(wsEvent("B", { body: { action: "join", resume: true } }));
    expect(ws.posts).toEqual([{ to: "B", data: { type: "joined", peers: 2, role: "guest" } }]);
  });

  it("cleans up a Gone peer and reports joined:1", async () => {
    const db = installFakeTable();
    const ws = installFakeSockets(["B"]);
    db.seed(ROOM, "A", "host");
    db.seed(ROOM, "B", "guest");
    await join(wsEvent("B", { body: { action: "join" } }));
    expect(ws.posts).toEqual([{ to: "B", data: { type: "joined", peers: 1, role: "guest" } }]);
    expect(db.roomMembers(ROOM)).toEqual(["B"]);
    expect(db.items.has("CONN#A|META")).toBe(false);
  });
});

describe("signal", () => {
  const payload = { type: "offer", sdp: "v=0 o=- 1 2 IN IP4 203.0.113.7" };

  it("forwards the payload unchanged to the other peer only", async () => {
    const db = installFakeTable();
    const ws = installFakeSockets(["A", "B", "X"]);
    db.seed(ROOM, "A", "host");
    db.seed(ROOM, "B");
    db.seed("another_room_123456", "X");
    await signal(wsEvent("A", { body: { action: "signal", payload } }));
    expect(ws.posts).toEqual([{ to: "B", data: payload }]);
  });

  it("never logs the payload", async () => {
    const db = installFakeTable();
    installFakeSockets(["A", "B"]);
    db.seed(ROOM, "A", "host");
    db.seed(ROOM, "B");
    await signal(wsEvent("A", { body: { action: "signal", payload } }));
    expect(logs.join("\n")).not.toContain("203.0.113.7");
    expect(logs.join("\n")).not.toContain(ROOM);
  });

  it("rejects malformed payloads with an error to the sender", async () => {
    const db = installFakeTable();
    const ws = installFakeSockets(["A", "B"]);
    db.seed(ROOM, "A", "host");
    db.seed(ROOM, "B");
    await signal(wsEvent("A", { body: { action: "signal", payload: { type: "evil" } } }));
    expect(ws.posts).toEqual([{ to: "A", data: expect.objectContaining({ type: "error" }) }]);
  });

  it("deletes the target's items when it is Gone", async () => {
    const db = installFakeTable();
    installFakeSockets(["A"]);
    db.seed(ROOM, "A", "host");
    db.seed(ROOM, "B");
    const res = await signal(wsEvent("A", { body: { action: "signal", payload } }));
    expect(res).toMatchObject({ statusCode: 200 });
    expect(db.roomMembers(ROOM)).toEqual(["A"]);
    expect(db.items.has("CONN#B|META")).toBe(false);
  });
});

describe("end", () => {
  it("host ends the room: marks it ended and tells the guest", async () => {
    const db = installFakeTable();
    const ws = installFakeSockets(["A", "B"]);
    db.seedRoom(ROOM, { hostTokenHash: HOST_HASH });
    db.seed(ROOM, "A", "host");
    db.seed(ROOM, "B", "guest");
    const res = await end(wsEvent("A", { body: { action: "end" } }));
    expect(res).toMatchObject({ statusCode: 200 });
    expect(db.room(ROOM)?.status).toBe("ended");
    expect(ws.posts).toEqual([{ to: "B", data: { type: "room-ended" } }]);
  });

  it("a guest cannot end the room", async () => {
    const db = installFakeTable();
    const ws = installFakeSockets(["A", "B"]);
    db.seedRoom(ROOM, { hostTokenHash: HOST_HASH });
    db.seed(ROOM, "A", "host");
    db.seed(ROOM, "B", "guest");
    const res = await end(wsEvent("B", { body: { action: "end" } }));
    expect(res).toMatchObject({ statusCode: 403 });
    expect(db.room(ROOM)?.status).toBe("open");
    expect(ws.posts).toEqual([]);
  });
});

describe("$disconnect", () => {
  it("removes both items and notifies the peer", async () => {
    const db = installFakeTable();
    const ws = installFakeSockets(["B"]);
    db.seed(ROOM, "A", "host");
    db.seed(ROOM, "B", "guest");
    await disconnect(wsEvent("A"));
    expect(db.roomMembers(ROOM)).toEqual(["B"]);
    expect(db.items.has("CONN#A|META")).toBe(false);
    expect(ws.posts).toEqual([{ to: "B", data: { type: "peer-left" } }]);
  });

  it("is a no-op for an unknown connection", async () => {
    installFakeTable();
    const ws = installFakeSockets([]);
    expect(await disconnect(wsEvent("ghost"))).toMatchObject({ statusCode: 200 });
    expect(ws.posts).toEqual([]);
  });
});

describe("ping and $default", () => {
  it("ping replies pong", async () => {
    const ws = installFakeSockets(["A"]);
    await ping(wsEvent("A", { body: { action: "ping" } }));
    expect(ws.posts).toEqual([{ to: "A", data: { type: "pong" } }]);
  });

  it("$default replies with an error and nothing else", async () => {
    const db = installFakeTable();
    const ws = installFakeSockets(["A"]);
    await fallback(wsEvent("A", { body: { action: "nope" } }));
    expect(ws.posts).toEqual([{ to: "A", data: expect.objectContaining({ type: "error" }) }]);
    expect(db.items.size).toBe(0);
  });
});
