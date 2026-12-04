import { parseServerMessage, type ClientMessage, type ServerMessage } from "@video-call/core";

const PING_INTERVAL_MS = 5 * 60 * 1000; // API Gateway closes idle sockets after 10 min
const MAX_BACKOFF_MS = 30_000;

export interface SignalingHandlers {
  onMessage(msg: ServerMessage): void;
  /** The very first connection attempt never opened (API Gateway rejected it, or no network). */
  onRejected(): void;
}

/**
 * WebSocket wrapper: join on open, 5-minute heartbeat, and silent reconnect
 * with exponential backoff. API Gateway also hard-closes sockets after 2h;
 * reconnects send `join` with `resume: true` so the other peer doesn't
 * renegotiate a working media connection.
 */
export class SignalingClient {
  private ws: WebSocket | null = null;
  private everOpened = false;
  private closedByUs = false;
  private attempt = 0;
  private pingTimer: ReturnType<typeof setInterval> | undefined;
  private retryTimer: ReturnType<typeof setTimeout> | undefined;
  private outbox: ClientMessage[] = [];

  constructor(
    private readonly url: string,
    private readonly roomId: string,
    private readonly handlers: SignalingHandlers,
    /** The host's token, appended so the server can grant host role. Empty for guests. */
    private readonly hostTokenValue = "",
  ) {}

  connect(): void {
    this.closedByUs = false;
    const host = this.hostTokenValue ? `&host=${encodeURIComponent(this.hostTokenValue)}` : "";
    const ws = new WebSocket(`${this.url}?room=${encodeURIComponent(this.roomId)}${host}`);
    this.ws = ws;

    ws.onopen = () => {
      const resume = this.everOpened;
      this.everOpened = true;
      this.attempt = 0;
      ws.send(JSON.stringify({ action: "join", resume } satisfies ClientMessage));
      for (const m of this.outbox.splice(0)) ws.send(JSON.stringify(m));
      this.pingTimer = setInterval(() => this.send({ action: "ping" }), PING_INTERVAL_MS);
    };

    ws.onmessage = (e) => {
      const msg = typeof e.data === "string" ? parseServerMessage(e.data) : null;
      if (msg) this.handlers.onMessage(msg);
    };

    // A rejected handshake (e.g. 403 room full) may surface as `error`, `close`, or
    // both depending on the runtime, so handle whichever comes first, once.
    let down = false;
    const onDown = () => {
      if (down) return;
      down = true;
      clearInterval(this.pingTimer);
      if (this.ws !== ws || this.closedByUs) return;
      if (!this.everOpened) {
        this.handlers.onRejected();
        return;
      }
      const delay = Math.min(MAX_BACKOFF_MS, 1000 * 2 ** this.attempt++);
      this.retryTimer = setTimeout(() => this.connect(), delay);
    };
    ws.onclose = onDown;
    ws.onerror = () => {
      // After open, an error is always followed by close; before open it may not be.
      if (ws.readyState !== WebSocket.OPEN) onDown();
    };
  }

  /** Sends now if open; otherwise queues until the next successful (re)connect. */
  send(msg: ClientMessage): void {
    if (this.ws?.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(msg));
    } else if (msg.action !== "ping") {
      this.outbox.push(msg);
    }
  }

  close(): void {
    this.closedByUs = true;
    clearInterval(this.pingTimer);
    clearTimeout(this.retryTimer);
    this.outbox = [];
    this.ws?.close();
    this.ws = null;
  }
}
