# Realtime Chat — backend

A WhatsApp-style chat backend: direct and group chats, live delivery,
read receipts, reactions, replies, file sharing, and notifications. Built
with Express 5, Socket.IO and TypeScript on MongoDB, Cassandra, Redis and
RabbitMQ. The React client lives in
[`realtime-chat-frontend`](../realtime-chat-frontend).

## Features

- **Auth.**
  - JWT access tokens (15 min) and rotating refresh tokens in httpOnly
    cookies.
  - Reuse detection: if a stolen refresh token is used, the whole session is
    revoked.
  - Logout from one device or all devices, a list of active sessions, and a
    password reset that can be used only once.
- **Chats.**
  - Direct and group conversations.
  - Group roles: owner, admin and member, with ownership transfer.
  - Unread counts and last-message previews from a single aggregation.
- **Messages.**
  - Real-time send, with an acknowledgement and optimistic-UI
    reconciliation (`clientId`).
  - Edit, soft delete, emoji reactions, quoted replies, pinned messages.
  - Delivered and read receipts.
  - Cursor-paginated history.
- **Files.**
  - Image and document attachments, with thumbnails made by `sharp` in a
    worker-thread pool.
  - Private files are served through expiring HMAC-signed URLs.
  - Profile avatars.
- **Presence.** Online status, last seen, typing indicators.
- **Notifications.** Queued through RabbitMQ, pushed live to online users.
- **Admin.** Platform statistics dashboard (Mongo aggregations).
- **Security.**
  - Helmet, Zod validation on every input, NoSQL-injection sanitizing.
  - Redis-backed rate limits (shared by all replicas).
  - Per-socket token buckets.
  - Path-traversal-safe storage.
- **Operations.**
  - Structured logs (pino) with request ids.
  - `/health` (liveness) and `/ready` (dependency checks).
  - Graceful shutdown; OpenAPI docs at `/docs`.

## Architecture

```mermaid
flowchart LR
  B[Browser<br/>React + RTK Query] -->|HTTPS + WebSocket| N[nginx]
  N -->|/api REST| A1[API replica 1]
  N --> A2[API replica 2]
  N --> A3[API replica 3]
  A1 & A2 & A3 --> M[(MongoDB<br/>users, conversations,<br/>sessions, notifications)]
  A1 & A2 & A3 --> C[(Cassandra<br/>message history)]
  A1 & A2 & A3 <--> R[(Redis<br/>revocation, presence,<br/>rate limits, Socket.IO adapter)]
  A1 & A2 & A3 --> Q[[RabbitMQ<br/>notification jobs]]
  Q --> A1 & A2 & A3
```

Code is layered as routes → controller → service → repository/model, with
Socket.IO handlers calling the same services as REST (`src/modules/*`,
`src/socket/handlers`).

## System design: why each store

| Store         | Holds                                                                                                  | Why                                                                                                                                                                                                 |
| ------------- | ------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **MongoDB**   | users, conversations, sessions, uploads, notifications                                                 | Relational-ish data with flexible documents. Aggregations (`$lookup`) build the chat list. Transactions on a replica set cover multi-document changes such as ownership transfer.                   |
| **Cassandra** | messages                                                                                               | Write-heavy, append-only, always read "latest N in one chat". Partition by `conversation_id`, cluster by `timeuuid` DESC, so a page is one sequential partition read and writes scale horizontally. |
| **Redis**     | revoked token ids, refresh-token families, presence (TTL keys), rate-limit counters, Socket.IO pub/sub | Shared, fast, expiring state. This is what keeps the API stateless and lets it run as several replicas.                                                                                             |
| **RabbitMQ**  | notification jobs                                                                                      | Sending a message shouldn't wait for N notification writes. Persistent queue with acks means jobs survive a crash and can be processed by separate consumers.                                       |

Deeper notes: [DATABASE.md](docs/DATABASE.md) (schemas, indexes, explain
plans), [CHAT_FEATURES.md](docs/CHAT_FEATURES.md) (receipts, reactions,
uploads), [PERFORMANCE.md](docs/PERFORMANCE.md) (load tests, scaling),
[DEPLOYMENT.md](docs/DEPLOYMENT.md), [TESTING.md](docs/TESTING.md).

### Key decisions and trade-offs

- **Access token in memory and refresh token in an httpOnly cookie.** Script
  injection (XSS) can't steal the long-lived token. Short access tokens plus
  a Redis deny-list make logout immediate.
- **Receipts as per-member high-water marks** (`readUpTo` updated with
  Mongo `$max`), not one row per message per reader. Each receipt is O(1)
  and can never move backwards when receipts arrive out of order.
- **Reply quotes copied at send time.** History reads need no joins, and
  editing the original doesn't rewrite quotes. This is the usual
  denormalization trade-off for a read-heavy path.
- **Soft delete in Cassandra.** The row stays, so pagination cursors stay
  valid; the content is wiped.
- **Signed file URLs** instead of auth headers on `<img>` tags. They expire,
  are rounded to the hour so browsers can cache them, and are checked in
  constant time.
- **Image processing in worker threads.** `sharp` would block the event loop
  that serves every WebSocket.

## Run locally

Requires Node 24 and Docker.

```bash
cp .env.example .env          # set JWT_SECRET (≥32 random chars)
docker compose up -d          # MongoDB, Cassandra, Redis, RabbitMQ
npm install
npm run dev                   # http://localhost:4000, docs at /docs
```

Or run everything, including the frontend, in containers on
http://localhost:8080:

```bash
docker compose --profile app up -d --build --scale api=3
```

## Scripts

| Command                             | What it does                                                     |
| ----------------------------------- | ---------------------------------------------------------------- |
| `npm run dev`                       | watch mode with tsx                                              |
| `npm run build && npm start`        | compile to `dist/` and run                                       |
| `npm test`                          | unit tests, then integration tests (needs the compose databases) |
| `npm run test:coverage`             | unit test coverage                                               |
| `npm run lint` / `typecheck`        | oxlint / tsc (app and tests)                                     |
| `npm run load:http` / `load:socket` | load tests (see PERFORMANCE.md)                                  |
| `npm run db:make-admin -- <email>`  | grant the platform admin role                                    |
| `npm run db:explain`                | print query plans for the hot queries                            |

## Tech stack

TypeScript · Express 5 · Socket.IO 4 (+ Redis adapter) · Mongoose ·
cassandra-driver · node-redis · amqplib · Zod · jsonwebtoken · bcrypt ·
multer · sharp · pino · Helmet · Jest + Supertest · autocannon · Docker ·
nginx · GitHub Actions
