# Performance and scaling

## How to run

```bash
API_RATE_LIMIT_PER_MIN=1000000 docker compose --profile app up -d --build --scale api=3
npm run load:http -- 50 15           # connections, seconds per scenario
npm run load:socket -- 200 10 30 2000 # users, group size, seconds, ms between sends
```

The rate limit is raised because every simulated user shares one IP.

## Results

Docker Desktop on one 16-core Windows laptop: load generator, nginx, the API
replicas and all four databases on the same machine. Treat the numbers as
relative, not as production capacity.

### HTTP (autocannon, 50 connections, 15 s)

| Endpoint                                      | 1 replica             | 3 replicas             |
| --------------------------------------------- | --------------------- | ---------------------- |
| `GET /health` (nginx + Express only)          | 883 req/s, p99 388 ms | 1260 req/s, p99 157 ms |
| `GET /conversations` (Mongo aggregation)      | 264 req/s, p50 178 ms | 563 req/s, p50 84 ms   |
| `GET /conversations/:id/messages` (Cassandra) | 240 req/s, p50 189 ms | 407 req/s, p50 110 ms  |

No errors and no non-2xx responses in any run. The stateless API scales
roughly linearly until the shared machine's CPU becomes the limit.

### Real-time fan-out (3 replicas)

200 users in groups of 10, each sending one message every 2 s for 30 s, over
WebSockets.

| Metric                  | Value                     |
| ----------------------- | ------------------------- |
| Messages in             | ~98 / s                   |
| Deliveries out          | ~885 / s                  |
| Delivered / expected    | 26,550 / 26,550 (no loss) |
| Latency p50 / p95 / p99 | 284 / 709 / 1044 ms       |

One earlier run showed a much worse tail (p95 3.7 s) with the same settings.
The cause was not identified; it is probably contention on the shared laptop,
since Mongo briefly hit 100% CPU while 200 users registered (bcrypt) just
before.

Each message causes a Cassandra insert, a Mongo update of the conversation
preview, a Redis pub/sub fan-out to the other replicas, and a RabbitMQ
notification job per recipient. That per-message work is why delivery
latency is far above the HTTP health-check latency.

## Design notes

- **Stateless API.** Sessions, revocation, presence and rate-limit counters
  live in Redis, so any replica can serve any request.
- **Cross-replica events.** `@socket.io/redis-adapter` publishes room
  broadcasts through Redis, so a user connected to replica 1 receives a
  message sent through replica 3. The integration and smoke tests check this.
- **Load balancing (nginx).** REST uses `least_conn`. WebSockets also use
  `least_conn`: one long connection needs no stickiness. The client tries
  WebSocket first, and only the HTTP long-polling fallback is routed by
  client-IP hash, because each polling request must reach the replica that
  holds its session.
- **Why not PM2 cluster mode?** Node's cluster module would need sticky
  sessions for Socket.IO polling (`@socket.io/sticky`) inside each machine.
  Containers with one process each, scaled by the orchestrator, keep one
  model for scaling from one machine to many.
- **Next bottlenecks.** In order: the Mongo preview write on every message
  (could be batched or debounced), the notification inserts (already async
  through RabbitMQ; consumers can scale on their own), then Cassandra
  partition size for very active chats (bucket the partition key by month).
