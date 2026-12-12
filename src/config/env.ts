import 'dotenv/config';
import { z } from 'zod';

// Every environment variable the app needs, validated once at startup.
// If something is missing or invalid, the app stops immediately with a clear
// message instead of failing later with a confusing runtime error.
const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(4000),

  MONGODB_URI: z.string().startsWith('mongodb', 'must be a mongodb:// or mongodb+srv:// URL'),

  CASSANDRA_CONTACT_POINTS: z
    .string()
    .default('localhost')
    .transform((value) => value.split(',').map((point) => point.trim())),
  CASSANDRA_DATACENTER: z.string().default('datacenter1'),
  CASSANDRA_KEYSPACE: z.string().regex(/^\w+$/, 'only letters, digits and _').default('chatapp'),

  REDIS_URL: z.string().startsWith('redis', 'must be a redis:// URL'),
  RABBITMQ_URL: z.string().startsWith('amqp', 'must be an amqp:// URL'),

  // No default on purpose: a guessable fallback like 'secret' would let anyone forge tokens.
  JWT_SECRET: z.string().min(32, 'must be at least 32 characters'),
  JWT_EXPIRES_IN: z.string().default('48h'),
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
