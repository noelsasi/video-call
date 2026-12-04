import { beforeAll, describe, expect, it, vi } from "vitest";
import { handler as create } from "../src/rooms/create";
import { handler as status } from "../src/rooms/status";
import { sha256 } from "../src/lib/secrets";
import { httpEvent, installFakeSockets, installFakeTable, wsEvent } from "./fakes";

const ADMIN = "s3cret-admin-key"; // matches test/setup.ts mock
const ORIGIN = "http://localhost:5173";
const body = (res: Awaited<ReturnType<typeof create>>) =>
  JSON.parse((res as { body: string }).body);

beforeAll(() => {
  process.env.ALLOWED_ORIGINS = ORIGIN;
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("POST /rooms", () => {
  it("creates a room with the admin key and returns a host token", async () => {
    const db = installFakeTable();
    const res = await create(httpEvent({ headers: { "x-admin-key": ADMIN }, origin: ORIGIN }));
    expect(res).toMatchObject({ statusCode: 201 });
    const { roomId, hostToken } = body(res);
    expect(roomId).toMatch(/^[A-Za-z0-9_-]{16,64}$/);
    expect(typeof hostToken).toBe("string");
    // Only the hash is stored, never the token itself.
    const room = db.room(roomId);
    expect(room?.status).toBe("open");
    expect(room?.hostTokenHash).toBe(sha256(hostToken));
    expect(JSON.stringify([...db.items.values()])).not.toContain(hostToken);
    expect(
      (res as { headers: Record<string, string> }).headers["Access-Control-Allow-Origin"],
    ).toBe(ORIGIN);
  });

  it("rejects a missing or wrong admin key", async () => {
    const db = installFakeTable();
    expect(await create(httpEvent({ origin: ORIGIN }))).toMatchObject({ statusCode: 401 });
    expect(
      await create(httpEvent({ headers: { "x-admin-key": "nope" }, origin: ORIGIN })),
    ).toMatchObject({ statusCode: 401 });
    expect(db.items.size).toBe(0);
  });
});

describe("GET /rooms/:roomId", () => {
  const ROOM = "room_abcdefghijkl1234";

  it("reports open and not full", async () => {
    const db = installFakeTable();
    db.seedRoom(ROOM);
    const res = await status(httpEvent({ pathParameters: { roomId: ROOM }, origin: ORIGIN }));
    expect(body(res)).toEqual({ status: "open", full: false });
  });

  it("reports full when two people are in", async () => {
    const db = installFakeTable();
    db.seedRoom(ROOM);
    db.seed(ROOM, "A", "host");
    db.seed(ROOM, "B", "guest");
    const res = await status(httpEvent({ pathParameters: { roomId: ROOM }, origin: ORIGIN }));
    expect(body(res)).toEqual({ status: "open", full: true });
  });

  it("reports ended and not-found", async () => {
    const db = installFakeTable();
    db.seedRoom(ROOM, { status: "ended" });
    expect(body(await status(httpEvent({ pathParameters: { roomId: ROOM } })))).toEqual({
      status: "ended",
      full: false,
    });
    expect(
      body(await status(httpEvent({ pathParameters: { roomId: "never_created_1234" } }))),
    ).toEqual({ status: "not-found", full: false });
  });

  it("reports not-found for an invalid id without touching the table", async () => {
    installFakeTable();
    const res = await status(httpEvent({ pathParameters: { roomId: "bad id" } }));
    expect(body(res)).toEqual({ status: "not-found", full: false });
  });
});

describe("OPTIONS preflight", () => {
  it("returns 204 with CORS method/header grants for an allowed origin", async () => {
    const { handler: preflight } = await import("../src/http/preflight");
    const res = (await preflight(httpEvent({ origin: ORIGIN }))) as {
      statusCode: number;
      headers: Record<string, string>;
    };
    expect(res.statusCode).toBe(204);
    expect(res.headers["Access-Control-Allow-Origin"]).toBe(ORIGIN);
    expect(res.headers["Access-Control-Allow-Headers"]).toContain("x-admin-key");
    expect(res.headers["Access-Control-Allow-Methods"]).toContain("POST");
  });

  it("does not grant CORS to a disallowed origin", async () => {
    const { handler: preflight } = await import("../src/http/preflight");
    const res = (await preflight(httpEvent({ origin: "https://evil.example" }))) as {
      headers: Record<string, string>;
    };
    expect(res.headers["Access-Control-Allow-Origin"]).toBeUndefined();
    expect(res.headers["Access-Control-Allow-Methods"]).toBeUndefined();
  });
});

describe("room management", () => {
  const ROOM = "room_abcdefghijkl1234";
  const admin = { "x-admin-key": ADMIN };

  it("POST /rooms stores a trimmed, capped label", async () => {
    const db = installFakeTable();
    const res = await create(
      httpEvent({ headers: admin, body: { label: "  Call with Priya  " + "x".repeat(100) } }),
    );
    const { roomId } = body(res);
    const label = String(db.room(roomId)?.label);
    expect(label.startsWith("Call with Priya")).toBe(true);
    expect(label.length).toBeLessThanOrEqual(60);
  });

  it("GET /rooms lists rooms newest first with live peer counts (admin only)", async () => {
    const { handler: list } = await import("../src/rooms/list");
    const db = installFakeTable();
    db.seedRoom("older_room_aaaaaaaa", { label: "Old", createdAt: 1000, status: "ended" });
    db.seedRoom("newer_room_bbbbbbbb", { label: "New", createdAt: 2000 });
    db.seed("newer_room_bbbbbbbb", "A", "host");

    expect(await list(httpEvent())).toMatchObject({ statusCode: 401 });

    const { rooms } = body(await list(httpEvent({ headers: admin })));
    expect(rooms.map((r: { label: string }) => r.label)).toEqual(["New", "Old"]);
    expect(rooms[0]).toMatchObject({ roomId: "newer_room_bbbbbbbb", status: "open", peers: 1 });
    expect(rooms[1]).toMatchObject({ status: "ended", peers: 0 });
    // Host token hashes never leave the server.
    expect(JSON.stringify(rooms)).not.toContain("hostTokenHash");
  });

  it("POST /rooms/:id/host issues a working token for an open room only", async () => {
    const { handler: host } = await import("../src/rooms/host");
    const db = installFakeTable();
    db.seedRoom(ROOM, { hostTokenHash: "old" });
    const ev = httpEvent({ headers: admin, pathParameters: { roomId: ROOM } });

    expect(await host(httpEvent({ pathParameters: { roomId: ROOM } }))).toMatchObject({
      statusCode: 401,
    });
    const { hostToken } = body(await host(ev));
    expect(db.room(ROOM)?.hostTokenHash).toBe(sha256(hostToken));

    db.seedRoom("ended_room_cccccccc", { status: "ended" });
    expect(
      await host(httpEvent({ headers: admin, pathParameters: { roomId: "ended_room_cccccccc" } })),
    ).toMatchObject({ statusCode: 410 });
  });
});

describe("POST /rooms/:id/end", () => {
  const ROOM = "room_abcdefghijkl1234";
  const TOKEN = "the-host-token";

  it("the host ends the call: room ended for good and the guest is told", async () => {
    const { handler: end } = await import("../src/rooms/end");
    const db = installFakeTable();
    const ws = installFakeSockets(["A", "B"]);
    db.seedRoom(ROOM, { hostTokenHash: sha256(TOKEN) });
    db.seed(ROOM, "A", "host");
    db.seed(ROOM, "B", "guest");

    const res = await end(
      httpEvent({ headers: { "x-host-token": TOKEN }, pathParameters: { roomId: ROOM } }),
    );
    expect(res).toMatchObject({ statusCode: 200 });
    expect(db.room(ROOM)?.status).toBe("ended");
    expect(typeof db.room(ROOM)?.endedAt).toBe("number");
    expect(ws.posts).toEqual([
      { to: "A", data: { type: "room-ended" } },
      { to: "B", data: { type: "room-ended" } },
    ]);
  });

  it("works even after the host's socket is already gone (no race with $disconnect)", async () => {
    const { handler: end } = await import("../src/rooms/end");
    const db = installFakeTable();
    const ws = installFakeSockets(["B"]);
    db.seedRoom(ROOM, { hostTokenHash: sha256(TOKEN) });
    db.seed(ROOM, "B", "guest"); // host's connection items already deleted
    const res = await end(
      httpEvent({ headers: { "x-host-token": TOKEN }, pathParameters: { roomId: ROOM } }),
    );
    expect(res).toMatchObject({ statusCode: 200 });
    expect(db.room(ROOM)?.status).toBe("ended");
    expect(ws.posts).toEqual([{ to: "B", data: { type: "room-ended" } }]);
  });

  it("the admin can end a room without joining it", async () => {
    const { handler: end } = await import("../src/rooms/end");
    const db = installFakeTable();
    installFakeSockets([]);
    db.seedRoom(ROOM, { hostTokenHash: sha256(TOKEN) });
    const res = await end(
      httpEvent({ headers: { "x-admin-key": ADMIN }, pathParameters: { roomId: ROOM } }),
    );
    expect(res).toMatchObject({ statusCode: 200 });
    expect(db.room(ROOM)?.status).toBe("ended");
  });

  it("a guest (no token) or a wrong token cannot end the room", async () => {
    const { handler: end } = await import("../src/rooms/end");
    const db = installFakeTable();
    installFakeSockets(["B"]);
    db.seedRoom(ROOM, { hostTokenHash: sha256(TOKEN) });
    for (const headers of [{}, { "x-host-token": "wrong" }] as Record<string, string>[]) {
      expect(await end(httpEvent({ headers, pathParameters: { roomId: ROOM } }))).toMatchObject({
        statusCode: 401,
      });
    }
    expect(db.room(ROOM)?.status).toBe("open");
  });

  it("after ending, the link can never be joined again", async () => {
    const { handler: end } = await import("../src/rooms/end");
    const { handler: connect } = await import("../src/signaling/connect");
    const db = installFakeTable();
    installFakeSockets([]);
    db.seedRoom(ROOM, { hostTokenHash: sha256(TOKEN) });
    await end(httpEvent({ headers: { "x-host-token": TOKEN }, pathParameters: { roomId: ROOM } }));
    const guest = await connect(wsEvent("G", { room: ROOM }));
    const host = await connect(wsEvent("H", { room: ROOM, host: TOKEN }));
    expect(guest).toMatchObject({ statusCode: 403 });
    expect(host).toMatchObject({ statusCode: 403 });
  });
});

describe("DELETE /rooms/:id", () => {
  const ROOM = "room_abcdefghijkl1234";
  const admin = { "x-admin-key": ADMIN };

  it("deletes an ended room; its link then reads as not found", async () => {
    const { handler: del } = await import("../src/rooms/delete");
    const db = installFakeTable();
    db.seedRoom(ROOM, { status: "ended" });
    const res = await del(httpEvent({ headers: admin, pathParameters: { roomId: ROOM } }));
    expect(res).toMatchObject({ statusCode: 200 });
    expect(db.room(ROOM)).toBeUndefined();
    expect(body(await status(httpEvent({ pathParameters: { roomId: ROOM } })))).toEqual({
      status: "not-found",
      full: false,
    });
  });

  it("refuses to delete an open room (end it first) and requires the admin key", async () => {
    const { handler: del } = await import("../src/rooms/delete");
    const db = installFakeTable();
    db.seedRoom(ROOM);
    expect(await del(httpEvent({ pathParameters: { roomId: ROOM } }))).toMatchObject({
      statusCode: 401,
    });
    expect(
      await del(httpEvent({ headers: admin, pathParameters: { roomId: ROOM } })),
    ).toMatchObject({ statusCode: 409 });
    expect(db.room(ROOM)?.status).toBe("open");
  });
});
