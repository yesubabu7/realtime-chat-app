import os from 'os';
import express from 'express';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import swaggerUi from 'swagger-ui-express';
import { env } from './config/env';
import { checkReadiness } from './common/health';
import { openApiSpec } from './docs/openapi';
import adminRoutes from './modules/admin/admin.routes';
import authRoutes from './modules/auth/auth.routes';
import conversationRoutes from './modules/conversations/conversation.routes';
import messageRoutes from './modules/messages/message.routes';
import notificationRoutes from './modules/notifications/notification.routes';
import filesRoutes from './modules/uploads/files.routes';
import userRoutes from './modules/users/user.routes';
import { errorHandler, notFoundHandler } from './middleware/errorHandler';
import { apiLimiter } from './middleware/rateLimit';
import { requestLogger } from './middleware/requestLogger';
import { sanitizeBody } from './middleware/sanitize';

// The Express app on its own, without listening on a port or connecting to
// databases. Tests (Supertest) can import it directly.
//
// Middleware runs top to bottom, so the order below is deliberate.
export const createApp = () => {
  const app = express();

  // Behind nginx / a load balancer, trust X-Forwarded-For so req.ip is the client.
  app.set('trust proxy', env.TRUST_PROXY);

  // 1. Request id + access log first, so even rejected requests are logged.
  app.use(requestLogger);

  // 2. Security headers: no MIME sniffing, no framing (clickjacking),
  //    HSTS, a Content-Security-Policy, and no "X-Powered-By: Express".
  app.use(helmet());

  // 3. Cookies (the refresh token) only travel cross-origin with an explicit
  //    origin and credentials: true. A '*' origin cannot be combined with cookies.
  app.use(cors({ origin: env.CLIENT_URL, credentials: true }));
  app.use(cookieParser());

  // 4. Parse JSON with a size cap (a 1 GB body would otherwise be read into memory),
  //    then strip "$" / "." keys against NoSQL injection.
  app.use(express.json({ limit: '100kb' }));
  app.use(sanitizeBody);

  // Ops endpoints: no rate limit, no auth.
  app.get('/health', (_req, res) => {
    // `instance` (the container's hostname) shows which replica answered.
    res.json({ status: 'ok', instance: os.hostname(), uptime: Math.round(process.uptime()) });
  });
  app.get('/ready', async (_req, res) => {
    const { ready, services } = await checkReadiness();
    res.status(ready ? 200 : 503).json({ status: ready ? 'ready' : 'not ready', services });
  });

  // API docs at /docs, raw spec at /docs/openapi.json.
  app.get('/docs/openapi.json', (_req, res) => {
    res.json(openApiSpec);
  });
  app.use('/docs', swaggerUi.serve, swaggerUi.setup(openApiSpec));

  // Files (images in chat) load many at a time, so they sit before the API
  // rate limit. Access is controlled by signed URLs instead.
  app.use('/files', filesRoutes);

  // 5. Rate limit everything below.
  app.use(apiLimiter);

  app.use('/auth', authRoutes);
  app.use('/conversations', conversationRoutes);
  app.use('/conversations', messageRoutes);
  app.use('/notifications', notificationRoutes);
  app.use('/users', userRoutes);
  app.use('/admin', adminRoutes);

  // 6. Order matters: these two must come after every route.
  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
};
