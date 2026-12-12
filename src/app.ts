import express from 'express';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import { env } from './config/env';
import authRoutes from './modules/auth/auth.routes';
import conversationRoutes from './modules/conversations/conversation.routes';
import messageRoutes from './modules/messages/message.routes';
import notificationRoutes from './modules/notifications/notification.routes';
import { errorHandler, notFoundHandler } from './middleware/errorHandler';

// The Express app on its own, without listening on a port or connecting to
// databases. Tests (Supertest) can import it directly.
export const createApp = () => {
  const app = express();

  // Cookies (the refresh token) only travel cross-origin with an explicit
  // origin and credentials: true. A '*' origin cannot be combined with cookies.
  app.use(cors({ origin: env.CLIENT_URL, credentials: true }));
  app.use(cookieParser());
  app.use(express.json({ limit: '100kb' }));

  app.get('/health', (_req, res) => {
    res.json({ status: 'ok', timestamp: new Date().toISOString() });
  });

  app.use('/auth', authRoutes);
  app.use('/conversations', conversationRoutes);
  app.use('/conversations', messageRoutes);
  app.use('/notifications', notificationRoutes);

  // Order matters: these two must come after every route.
  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
};
