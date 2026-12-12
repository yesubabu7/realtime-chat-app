import { RequestHandler } from 'express';
import { rateLimit, Options } from 'express-rate-limit';
import { RedisStore } from 'rate-limit-redis';
import { env } from '../config/env';
import { redisClient } from '../config/redis';

// Counters live in Redis, not in process memory. With 3 API servers behind a
// load balancer, an in-memory limit would let an attacker get 3x the attempts.
const store = (prefix: string) =>
  redisClient?.isOpen
    ? new RedisStore({
        prefix: `ratelimit:${prefix}:`,
        sendCommand: (...args: string[]) => redisClient.sendCommand(args),
      })
    : undefined; // no Redis (e.g. some tests): fall back to memory

const limiter = (prefix: string, options: Partial<Options>) =>
  rateLimit({
    standardHeaders: 'draft-8', // RateLimit-* headers tell clients when to retry
    legacyHeaders: false,
    store: store(prefix),
    handler: (_req, res, _next, opts) => {
      res.status(opts.statusCode).json({ error: 'Too many requests, please try again later' });
    },
    ...options,
  });

// Built on first use, not at import time: the Redis client only exists
// after the server has connected, which happens after modules are loaded.
const lazy = (build: () => RequestHandler): RequestHandler => {
  let handler: RequestHandler | undefined;
  return (req, res, next) => {
    handler ??= build();
    return handler(req, res, next);
  };
};

// Every API route: generous, only stops floods.
export const apiLimiter = lazy(() =>
  limiter('api', { windowMs: 60_000, limit: env.API_RATE_LIMIT_PER_MIN }),
);

// Login and register: slow down password guessing. Keyed by IP + email, so
// one attacker cannot lock a victim out from everywhere. Successful logins
// do not count.
export const authLimiter = lazy(() =>
  limiter('auth', {
    windowMs: 15 * 60_000,
    limit: 10,
    skipSuccessfulRequests: true,
    keyGenerator: (req) => {
      const email = typeof req.body?.email === 'string' ? req.body.email.toLowerCase() : '';
      return `${req.ip}:${email}`;
    },
  }),
);

// Emails cost money and can be used to spam someone's inbox.
export const emailLimiter = lazy(() => limiter('email', { windowMs: 60 * 60_000, limit: 5 }));
