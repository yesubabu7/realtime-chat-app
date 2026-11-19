import dotenv from 'dotenv';
dotenv.config();

import express from 'express';
import cors from 'cors';
import http from 'http';
import { connectMongoDB, connectCassandra, initCassandraSchema, connectRedis, connectRabbitMQ } from './config/db';
import { initSocket } from './socket';
import authRoutes from './modules/auth/auth.routes';
import conversationRoutes from './modules/conversations/conversation.routes';
import messageRoutes from './modules/messages/message.routes';
import notificationRoutes from './modules/notifications/notification.routes';
import { setNotificationIO, startNotificationConsumer } from './modules/notifications/notification.service';

const app = express();
const server = http.createServer(app);

app.use(cors());
app.use(express.json());

// REST routes
app.use('/auth', authRoutes);
app.use('/conversations', conversationRoutes);
app.use('/conversations', messageRoutes);
app.use('/notifications', notificationRoutes);

app.get('/health', (req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

const PORT = process.env.PORT || 4000;

const start = async () => {
  try {
    await connectMongoDB();
    await initCassandraSchema();
    await connectCassandra();
    await connectRedis();
    await connectRabbitMQ();

    const io = initSocket(server);
    setNotificationIO(io);
    startNotificationConsumer();

    server.listen(PORT, () => {
      console.log(`Server running on http://localhost:${PORT}`);
    });
  } catch (err) {
    console.error('Failed to start server:', err);
    process.exit(1);
  }
};

start();
