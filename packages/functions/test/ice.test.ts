import { describe, expect, it, vi } from "vitest";
import { createHandler, STUN_FALLBACK } from "../src/ice/handler";
import { CloudflareTurnProvider } from "../src/ice/providers/cloudflare";

const cfResponse = {
  iceServers: [
    { urls: ["stun:stun.cloudflare.com:3478", "stun:stun.cloudflare.com:53"] },
    {
      urls: [
        "turn:turn.cloudflare.com:3478?transport=udp",
        "turn:turn.cloudflare.com:53?transport=udp",
      ],
      username: "u",
      credential: "c",
    },
  ],
};

describe("CloudflareTurnProvider", () => {
  it("calls generate-ice-servers with bearer auth and ttl, and drops port 53", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify(cfResponse), { status: 201 }));
    const servers = await new CloudflareTurnProvider("kid", "tok", fetchMock).getIceServers(7200);

    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(
      "https://rtc.live.cloudflare.com/v1/turn/keys/kid/credentials/generate-ice-servers",
    );
    expect(init.method).toBe("POST");
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer tok");
    expect(JSON.parse(String(init.body))).toEqual({ ttl: 7200 });
    expect(servers).toEqual([
      { urls: ["stun:stun.cloudflare.com:3478"] },
      { urls: ["turn:turn.cloudflare.com:3478?transport=udp"], username: "u", credential: "c" },
    ]);
  });

  it("throws on non-2xx", async () => {
    const fetchMock = vi.fn(async () => new Response("nope", { status: 401 }));
    await expect(
      new CloudflareTurnProvider("k", "t", fetchMock).getIceServers(60),
    ).rejects.toThrow();
  });
});

describe("GET /ice", () => {
  it("returns relay:true with provider servers", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const servers = [{ urls: "turn:x", username: "u", credential: "c" }];
    const res = await createHandler(() => ({ getIceServers: async () => servers }))();
    expect(res).toMatchObject({ statusCode: 200 });
    expect(JSON.parse((res as { body: string }).body)).toEqual({
      iceServers: servers,
      relay: true,
    });
  });

  it("falls back to STUN-only with relay:false when the provider fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await createHandler(() => ({
      getIceServers: async () => {
        throw new Error("down");
      },
    }))();
    expect(JSON.parse((res as { body: string }).body)).toEqual(STUN_FALLBACK);
    expect(STUN_FALLBACK.iceServers[0]?.urls).toBe("stun:stun.cloudflare.com:3478");
  });
});

describe("CORS", () => {
  it("echoes only allowed origins", async () => {
    const { corsHeaders } = await import("../src/lib/cors");
    const allowed = "https://d123.cloudfront.net,http://localhost:5173";
    expect(corsHeaders("https://d123.cloudfront.net", allowed)).toMatchObject({
      "Access-Control-Allow-Origin": "https://d123.cloudfront.net",
    });
    expect(
      corsHeaders("https://evil.example", allowed)["Access-Control-Allow-Origin"],
    ).toBeUndefined();
    expect(corsHeaders(undefined, allowed)["Access-Control-Allow-Origin"]).toBeUndefined();
  });
});
