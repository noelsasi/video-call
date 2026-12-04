import { describe, expect, it, vi } from "vitest";
import { CandidateQueue, type CandidateTarget } from "./candidateQueue";

function fakePc() {
  const applied: string[] = [];
  const pc: CandidateTarget & { remoteDescription: RTCSessionDescription | null } = {
    remoteDescription: null,
    addIceCandidate: async (c) => void applied.push(c.candidate ?? ""),
  };
  return { pc, applied };
}

describe("CandidateQueue", () => {
  it("queues until the remote description is set, then flushes in order", async () => {
    const { pc, applied } = fakePc();
    const q = new CandidateQueue(pc);
    await q.add({ candidate: "a" });
    await q.add({ candidate: "b" });
    expect(applied).toEqual([]);
    expect(q.size).toBe(2);

    pc.remoteDescription = { type: "offer", sdp: "x" } as RTCSessionDescription;
    await q.flush();
    expect(applied).toEqual(["a", "b"]);
    expect(q.size).toBe(0);
  });

  it("applies immediately once the remote description exists", async () => {
    const { pc, applied } = fakePc();
    pc.remoteDescription = { type: "answer", sdp: "x" } as RTCSessionDescription;
    const q = new CandidateQueue(pc);
    await q.add({ candidate: "c" });
    expect(applied).toEqual(["c"]);
    expect(q.size).toBe(0);
  });

  it("a failing candidate does not stop the rest", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const applied: string[] = [];
    const pc: CandidateTarget = {
      remoteDescription: null,
      addIceCandidate: async (c) => {
        if (c.candidate === "bad") throw new DOMException("bad", "OperationError");
        applied.push(c.candidate ?? "");
      },
    };
    const q = new CandidateQueue(pc);
    await q.add({ candidate: "bad" });
    await q.add({ candidate: "good" });
    (pc as { remoteDescription: unknown }).remoteDescription = {};
    await q.flush();
    expect(applied).toEqual(["good"]);
  });
});
