# Architecture

```
 Browser A ──── WebRTC media (DTLS-SRTP, peer-to-peer or via TURN) ──── Browser B
     │                                                                  │
     ├── GET /ice ─────► HTTP API ─► ice Lambda ─► Cloudflare TURN      │
     │                                                                  │
     └── wss ──► API Gateway WebSocket ─► signaling Lambdas ◄── wss ────┘
                                      │
                                      ▼
                       DynamoDB (connections only, 24h TTL)
```

The backend never sees media. Signaling Lambdas forward SDP and ICE candidates
as opaque payloads and never log them, because they contain IP addresses. Logs
record only the route, a 12-character SHA-256 prefix of the room ID, and errors.
API Gateway access logs are trimmed so they leave out caller IPs and user agents.

## Data model

There is one DynamoDB table, billed on demand. Every item has `expiresAt`, a TTL
of 24 hours.

| Item              | pk                  | sk                  | attrs    |
| ----------------- | ------------------- | ------------------- | -------- |
| Room membership   | `ROOM#<roomId>`     | `CONN#<connection>` |          |
| Connection lookup | `CONN#<connection>` | `META`              | `roomId` |

## Signaling flow

```
A (host)                         Server                           B (joiner)
  │ connect ?room=R ───────────►  $connect: <2 in room → store    │
  │ {action:join} ─────────────►  join                            │
  │ ◄──────────── {type:joined, peers:1}                          │
  │                                $connect ◄──────── connect ?room=R
  │                                join     ◄──────── {action:join}
  │ ◄──────────── {type:peer-joined}                              │
  │                                {type:joined, peers:2} ───────►│
  │ signal{offer} ─────────────►  forward ───────────────────────►│
  │ ◄─────────────────────────── forward ◄────── signal{answer}   │
  │ ◄── signal{candidate} … trickle ICE in both directions … ───► │
  │          (media connects, both timers start)                  │
  │ signal{bye} ───────────────►  forward ───────────────────────►│ ends call
```

**Offerer rule.** The peer already in the room, which receives `peer-joined`,
always creates the offer, and the joiner only answers. Offers can't collide, so
the code doesn't need "perfect negotiation".

## Messages

The schemas live in `packages/core/src/messages.ts`.

Client → server (API Gateway routes on `$request.body.action`):

| action   | body                                            | effect                                                              |
| -------- | ----------------------------------------------- | ------------------------------------------------------------------- |
| `join`   | `{ resume?: boolean }`                          | `peer-joined` to the other peer (unless resume); `joined` to sender |
| `signal` | `{ payload: offer / answer / candidate / bye }` | forwarded unchanged to the other peer                               |
| `ping`   | –                                               | replies `pong` (keeps the socket alive)                             |
| other    | –                                               | `$default` replies `error`                                          |

Server → client: `joined {peers}`, `peer-joined`, `peer-left`, `pong`,
`error {message}`, plus the forwarded `offer {sdp}`, `answer {sdp}`,
`candidate {candidate}` and `bye`.

The `$connect` route checks the `?room=` query against `^[A-Za-z0-9_-]{16,64}$`
and rejects anything else with 400. A room that already holds two members gets 403. `$disconnect` deletes both of the connection's items and sends `peer-left`
to the other member.

## Resilience

- **Stale connections.** If posting to a connection throws `GoneException`, its
  items are deleted. When a room looks full, `$connect` first checks each member
  with `GetConnection` and prunes any dead ones. A missed `$disconnect` therefore
  can't lock a room for 24 hours.
- **Socket limits.** API Gateway closes sockets after 10 minutes idle and 2 hours
  total. The client pings every 5 minutes. If the socket drops mid-call, the client
  reconnects silently with exponential backoff (1 s up to 30 s) and sends
  `join {resume:true}`.
- **Signaling drops without media drops.** On `peer-left`, the client ignores the
  message if its RTCPeerConnection is still `connected`. Otherwise it resets to
  waiting-for-peer with a fresh RTCPeerConnection and keeps the local stream.
- **Refresh mid-call.** The refreshed tab joins fresh (no resume), so the other
  side gets `peer-joined`, builds a new RTCPeerConnection and sends a new offer.
- **ICE failure.** On `failed`, the offerer does one ICE restart. The answerer
  waits for it. If the connection hasn't recovered after another failure, or after
  20 seconds, the UI shows an error with a Retry button.
- **TURN outage.** `/ice` falls back to STUN only with `relay:false`, and the UI
  shows a warning.

## Simplifications (deliberate)

- **Join race.** `$connect` reads the room and then writes, which is not atomic.
  Two people joining at the same instant could make a room of three. That is rare
  and harmless for a link shared with one person, so there is no conditional write
  or counter item.
- **`resume` flag on `join`.** This one extension to the spec stops a signaling
  reconnect from triggering needless renegotiation, which would cause a visible
  glitch.
- **Room-full detection.** Browsers don't expose the HTTP status of a rejected
  WebSocket handshake. If the first connection attempt closes without ever opening,
  and the `/ice` request reached our backend, the client treats it as "room full".
  If the backend was unreachable, it shows a connection error instead.
- **CORS in the Lambda.** The ICE Lambda answers CORS itself (`ALLOWED_ORIGINS`)
  instead of using API Gateway's CORS config. The site needs the API's URL at
  build time, so API-level CORS on the site's URL would create a dependency cycle.
  Non-prod stages also allow `localhost:5173`.
- **Public `/ice` endpoint.** It is unauthenticated, as the spec requires no
  accounts. Abuse is limited by stage throttling (rate 10/s, burst 20) and the
  browser origin check. A determined attacker could still mint TURN credentials
  with curl. If that becomes a cost problem, require a live signaling connection
  ID before issuing credentials.
- **Swappable TURN provider.** `TurnProvider` in
  `packages/functions/src/ice/providers/types.ts` has a single
  `getIceServers(ttl)` method. To switch to KVS TURN or coturn, add an
  implementation and change `defaultProvider()`.
- **SST version.** The spec says SST v3. The current release is v4 (4.17.x), which
  keeps the same `$config` and `sst.aws.*` component API, so this project uses v4.
