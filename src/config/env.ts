import 'dotenv/config';
import { z } from 'zod';

// Every environment variable the app needs, validated once at startup.
// If something is missing or invalid, the app stops immediately with a clear
// message instead of failing later with a confusing runtime error.
const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(4000),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  // Number of proxies in front of the app (nginx, a load balancer). Needed so
  // req.ip is the real client IP for rate limiting, not the proxy's IP.
  TRUST_PROXY: z.coerce.number().int().min(0).default(0),
  // Must be longer than the load balancer's idle timeout (60s on AWS ALB),
  // or Node may close a keep-alive connection the balancer is about to reuse
  // and the client gets a random 502.
  KEEP_ALIVE_TIMEOUT_MS: z.coerce.number().int().positive().default(65_000),
  // Requests per minute per client IP across all API routes. Raise it for
  // load tests, where every simulated user shares one IP.
  API_RATE_LIMIT_PER_MIN: z.coerce.number().int().positive().default(300),

  MONGODB_URI: z.string().startsWith('mongodb', 'must be a mongodb:// or mongodb+srv:// URL'),

  CASSANDRA_CONTACT_POINTS: z
    .string()
    .default('localhost')
    .transform((value) => value.split(',').map((point) => point.trim())),
  CASSANDRA_DATACENTER: z.string().default('datacenter1'),
  CASSANDRA_KEYSPACE: z.string().regex(/^\w+$/, 'only letters, digits and _').default('chatapp'),

  REDIS_URL: z.string().startsWith('redis', 'must be a redis:// URL'),
  RABBITMQ_URL: z.string().startsWith('amqp', 'must be an amqp:// URL'),
  // Prefix for RabbitMQ exchange/queue names and the Socket.IO Redis
  // pub/sub channel, so tests (or a second app) sharing one broker or Redis
  // never receive each other's messages. (Redis pub/sub ignores the db number.)
  CHANNEL_PREFIX: z
    .string()
    .regex(/^[\w.-]*$/)
    .default(''),

  // No default on purpose: a guessable fallback like 'secret' would let anyone forge tokens.
  JWT_SECRET: z.string().min(32, 'must be at least 32 characters'),
  // Short-lived access token (sent in the Authorization header)...
  ACCESS_TOKEN_TTL: z.string().default('15m'),
  // ...plus a long-lived refresh token (httpOnly cookie) to get new access tokens.
  REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().positive().default(7),
  // How long an already-rotated refresh token gets 409 "retry" instead of
  // being treated as theft (two tabs refreshing at the same moment).
  REFRESH_REUSE_GRACE_MS: z.coerce.number().int().min(0).default(10_000),

  // The React app's URL: allowed CORS origin and base of password-reset links.
  CLIENT_URL: z.url().default('http://localhost:5173'),
  // 'strict' works when frontend and API share a site (localhost:5173 + localhost:4000).
  // Use 'none' (HTTPS only) when they are on different domains in production.
  COOKIE_SAME_SITE: z.enum(['strict', 'lax', 'none']).default('strict'),

  // Where uploaded files are stored (local storage driver).
  UPLOAD_DIR: z.string().default('uploads'),
  MAX_UPLOAD_MB: z.coerce.number().positive().default(10),
  // Size of the worker-thread pool that makes image thumbnails.
  IMAGE_WORKERS: z.coerce.number().int().min(1).max(8).default(2),

  // Optional: without SMTP settings, emails are printed to the console (dev mode).
  SMTP_HOST: z.string().optional(),
  SMTP_PORT: z.coerce.number().int().positive().default(587),
  SMTP_USER: z.string().optional(),
  SMTP_PASS: z.string().optional(),
  MAIL_FROM: z.string().default('Chat App <no-reply@chatapp.local>'),
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  console.error('Invalid environment variables:');
  for (const issue of parsed.error.issues) {
    console.error(`  - ${issue.path.join('.')}: ${issue.message}`);
  }
  process.exit(1);
}

export const env = parsed.data;
export type Env = typeof env;
