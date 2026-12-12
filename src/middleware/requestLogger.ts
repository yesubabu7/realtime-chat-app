import { randomUUID } from 'crypto';
import { pinoHttp } from 'pino-http';
import { logger } from '../common/logger';
import { AuthRequest } from './auth';

// Logs one line per request (method, url, status, duration) and gives every
// request an id. The id is returned in the X-Request-Id header, so a user's
// bug report can be matched to the exact server log lines.
export const requestLogger = pinoHttp({
  logger,
  genReqId: (req, res) => {
    const incoming = req.headers['x-request-id'];
    // Accept an id from a proxy/load balancer, otherwise make one.
    const id =
      typeof incoming === 'string' && /^[\w-]{1,64}$/.test(incoming) ? incoming : randomUUID();
    res.setHeader('X-Request-Id', id);
    return id;
  },
  customLogLevel: (_req, res, err) => {
    if (err || res.statusCode >= 500) return 'error';
    if (res.statusCode >= 400) return 'warn';
    return 'info';
  },
  // Health checks every few seconds would drown the real traffic.
  autoLogging: { ignore: (req) => req.url === '/health' || req.url === '/ready' },
  customProps: (req) => ({ userId: (req as AuthRequest).user?.id }),
  serializers: {
    req: (req) => ({ id: req.id, method: req.method, url: req.url }),
    res: (res) => ({ statusCode: res.statusCode }),
  },
});
