import pino from 'pino';
import { env } from '../config/env';

// Structured JSON logs: one object per line, so tools like Loki, ELK or
// CloudWatch can search them by field (requestId, userId, statusCode...).
// In development they are pretty-printed for humans instead.
export const logger = pino({
  level: env.LOG_LEVEL,
  base: { service: 'chat-api' },
  // Never write secrets into logs, even by accident.
  redact: {
    paths: [
      'req.headers.authorization',
      'req.headers.cookie',
      'res.headers["set-cookie"]',
      '*.password',
      '*.token',
      '*.accessToken',
    ],
    censor: '[redacted]',
  },
  ...(env.NODE_ENV === 'development'
    ? {
        transport: {
          target: 'pino-pretty',
          options: { translateTime: 'HH:MM:ss', ignore: 'pid,hostname,service' },
        },
      }
    : {}),
});
