import { beforeAll, describe, expect, it, vi } from "vitest";
import { handler as create } from "../src/rooms/create";
import { handler as status } from "../src/rooms/status";
import { sha256 } from "../src/lib/secrets";
import { httpEvent, installFakeTable } from "./fakes";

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
