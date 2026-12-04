/** The minimal slice of RTCPeerConnection the queue needs (keeps it unit-testable). */
export interface CandidateTarget {
  readonly remoteDescription: RTCSessionDescription | null;
  addIceCandidate(candidate: RTCIceCandidateInit): Promise<void>;
}

/**
 * Remote ICE candidates can arrive before the remote description is set
 * (trickle ICE). Queue them until it is, then apply in arrival order.
 */
export class CandidateQueue {
  private pending: RTCIceCandidateInit[] = [];

  constructor(private readonly target: CandidateTarget) {}

  get size(): number {
    return this.pending.length;
  }

  async add(candidate: RTCIceCandidateInit): Promise<void> {
    if (this.target.remoteDescription) {
      await this.apply(candidate);
    } else {
      this.pending.push(candidate);
    }
  }

  /** Call right after setRemoteDescription. */
  async flush(): Promise<void> {
    const queued = this.pending;
    this.pending = [];
    for (const c of queued) await this.apply(c);
  }

  private async apply(candidate: RTCIceCandidateInit): Promise<void> {
    try {
      await this.target.addIceCandidate(candidate);
    } catch (err) {
      // A single bad candidate must not break the call.
      console.warn("Ignoring ICE candidate that failed to apply", (err as Error).name);
    }
  }
}
