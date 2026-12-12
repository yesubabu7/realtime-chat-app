import express from 'express';
import cors from 'cors';
import authRoutes from './modules/auth/auth.routes';
import conversationRoutes from './modules/conversations/conversation.routes';
import messageRoutes from './modules/messages/message.routes';
import notificationRoutes from './modules/notifications/notification.routes';
import { errorHandler, notFoundHandler } from './middleware/errorHandler';

// The Express app on its own, without listening on a port or connecting to
// databases. Tests (Supertest) can import it directly.
export const createApp = () => {
  const app = express();

  app.use(cors());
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
