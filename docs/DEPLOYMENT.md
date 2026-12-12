# Deployment

## Run everything in containers

```bash
cp .env.example .env               # set JWT_SECRET
docker compose --profile app up -d --build
open http://localhost:8080
```

| Service     | Image                                                 | Notes                                                      |
| ----------- | ----------------------------------------------------- | ---------------------------------------------------------- |
| `web`       | nginx + the React build (`../realtime-chat-frontend`) | the only published port (8080)                             |
| `api`       | this repo's `Dockerfile`                              | reachable only through nginx                               |
| `mongo`     | mongo:7, single-node replica set                      | transactions need a replica set                            |
| `cassandra` | cassandra:4.1                                         | message history                                            |
| `redis`     | redis:7                                               | token revocation, presence, rate limits, Socket.IO adapter |
| `rabbitmq`  | rabbitmq:3.13                                         | notification queue                                         |

`api` starts only after every database reports healthy (`depends_on:
condition: service_healthy`). Without `--profile app`, compose starts only the
databases, which is what `npm run dev` needs.

## Request flow

```
browser ──► nginx (web:80)
             ├─ /            static React build, index.html for client routes
             ├─ /assets/*    hashed files, cached for a year
             └─ /api/*  ───► api:4000   (prefix stripped; WebSocket upgrade)
```

Serving the frontend and API from **one origin** removes a class of problems:

- No CORS preflights.
- The refresh cookie stays `SameSite=Strict`. The API scopes it to
  `Path=/auth`; nginx rewrites that to `/api/auth`
  (`proxy_cookie_path`) because that is the path the browser sees.
- Socket.IO uses path `/api/socket.io`. The client derives it from
  `VITE_API_URL`.

If the frontend lives on a CDN with the API on another domain instead, set
`CLIENT_URL` to the frontend origin, `COOKIE_SAME_SITE=none` (HTTPS only) and
`VITE_API_URL=https://api.example.com`.

## The image

Multi-stage `Dockerfile`:

1. **build**: `npm ci`, then `tsc` into `dist/`.
2. **deps**: `npm ci --omit=dev`, so TypeScript, Jest and friends are not
   shipped.
3. **runtime**: `node:24-alpine` with only `dist/` and production
   `node_modules`. It runs as the non-root `node` user, has a `HEALTHCHECK`
   on `/health`, and starts with `CMD ["node", "dist/server.js"]`.

Two runtime details:

- **Signals.** Node runs directly, not through `npm start`, so SIGTERM from
  `docker stop` or Kubernetes reaches the app. The app then stops accepting
  connections, finishes in-flight requests, and closes its database
  connections. Compose adds `init: true` so a tiny init process is PID 1 and
  reaps zombie processes.
- **Native modules.** `sharp` ships prebuilt binaries per platform. Because
  `npm ci` runs inside the Alpine image, it fetches the musl build, not the
  one from a Windows or Mac machine.

## Production checklist

| Setting                                                                               | Why                                                                                                                      |
| ------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| `NODE_ENV=production`                                                                 | Express and library optimizations; JSON logs                                                                             |
| `JWT_SECRET` (≥32 random chars) from a secret manager                                 | no default on purpose; the app refuses to start without it                                                               |
| `TRUST_PROXY=<number of proxies>`                                                     | `req.ip` must be the client, not the load balancer, or every user shares one rate limit                                  |
| `KEEP_ALIVE_TIMEOUT_MS` > load balancer idle timeout (AWS ALB: 60s, default here 65s) | otherwise Node closes keep-alive sockets the LB is about to reuse, causing random 502s                                   |
| LB health checks: `/health` = liveness, `/ready` = readiness                          | `/ready` checks Mongo, Redis, Cassandra and RabbitMQ, so a broken instance is taken out of rotation instead of restarted |
| WebSocket support + idle timeout ≥ 1 min on the LB                                    | Socket.IO pings every 25s                                                                                                |
| Sticky sessions if clients may use HTTP long-polling                                  | each polling request must reach the instance that holds its session; WebSocket-only clients don't need them              |
| `UPLOAD_DIR` on a shared volume, or swap the storage driver for S3                    | local disk is per instance; `StorageDriver` in `src/common/storage.ts` is the seam                                       |
| SMTP settings                                                                         | otherwise reset emails are only logged                                                                                   |

Managed equivalents of the compose services: MongoDB Atlas, Amazon Keyspaces
or DataStax Astra (Cassandra), ElastiCache or Upstash (Redis), Amazon MQ or
CloudAMQP (RabbitMQ).

## CI (`.github/workflows/ci.yml`)

| Job           | Runs                                                                                      |
| ------------- | ----------------------------------------------------------------------------------------- |
| `checks`      | oxlint, Prettier, `tsc` (app + tests), unit tests with coverage (uploaded as an artifact) |
| `integration` | `docker compose up --wait` for the four databases, then the integration suite             |
| `docker`      | builds the production image (layer cache in GitHub Actions), after `checks` passes        |

The integration job uses the same compose file as local development, rather
than GitHub `services:`. Mongo has to start with `--replSet`, and
`services:` can't pass a command.
