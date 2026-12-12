# Testing

```bash
docker compose up -d      # Mongo, Cassandra, Redis, RabbitMQ
npm test                  # unit, then integration
npm run test:unit         # fast, no services needed
npm run test:integration  # needs the services above
npm run test:coverage     # unit coverage report
```

## Two layers

**Unit tests** (`tests/unit`) test pure logic with no I/O: signed-URL HMAC and
expiry, path-traversal protection, the socket token bucket (Jest fake timers),
the validation middleware and error handler (a tiny Express app driven with
Supertest), group roles, token generation.

**Integration tests** (`tests/integration`) are black-box. Each file starts the
real server as a child process on a free port (`tests/helpers.ts` → `startApp`)
and talks to it only over HTTP (Supertest) and WebSockets (socket.io-client).
Nothing in the app is mocked, so they catch what unit tests can't: Mongo
transactions and aggregations, Cassandra queries, Redis revocation and
presence, RabbitMQ notifications, sharp in worker threads, socket rooms.

Covered: register/login, refresh-token rotation and reuse detection,
logout/logout-all (including socket disconnect), session revoke, password
reset (single use, kills old sessions, no account enumeration), group
roles/permissions with live events, messaging (send, clientId echo,
membership, validation, rate limiting, cursor paging, edit, reactions,
replies, soft delete), receipts (`$max` never moves back), unread counts,
uploads (thumbnails, forged/expired links, type/content/size checks,
one-time attachment claim), avatars.

## Isolation from dev data

`tests/setup-env.ts` points everything at test resources before any app code
loads: the `chatapp_test` Mongo database and Cassandra keyspace, Redis
database 1, a `test.` prefix for RabbitMQ queues and the Socket.IO Redis
channel (pub/sub ignores the database number), and an `uploads-test` folder.
`tests/global-setup.ts` wipes them before each run and refuses to touch
anything whose name doesn't look like a test resource.

The refresh-token reuse grace window is 10s in production;
`REFRESH_REUSE_GRACE_MS=300` keeps that test fast.

## Why the server runs in a child process

Running the app inside Jest's VM sandbox breaks the MongoDB driver's handshake
("Missing required sub-document 'driver'"): the sandbox's globals differ from
the ones native async code produces, and the driver's checks fail. A child
process is also closer to production: same entry point, real ports, and no
module-level state leaking between test files.

Jest uses `@swc/jest` to compile TypeScript, because ts-jest doesn't support
TypeScript 7 yet.
