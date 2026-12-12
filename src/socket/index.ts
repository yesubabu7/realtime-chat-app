import { Server as HttpServer } from 'http';
import { createAdapter } from '@socket.io/redis-adapter';
import { Server } from 'socket.io';
import { redisClient } from '../config/redis';
import { env } from '../config/env';
import { verifyAccessToken } from '../modules/auth/token';
import { setIO } from './emitter';
import { listConversationIds } from '../modules/conversations/conversation.service';
import { registerConversationHandlers } from './handlers/conversation.handler';
import { registerMessageHandlers } from './handlers/message.handler';
import { registerPresenceHandlers } from './handlers/presence.handler';
import { conversationRoom, userRoom } from './rooms';
import { AuthSocket } from './types';
import { logger } from '../common/logger';

export const initSocket = async (httpServer: HttpServer) => {
  const io = new Server(httpServer, {
    cors: { origin: env.CLIENT_URL, credentials: true },
  });

  // Redis adapter = horizontal scaling. With 2+ API servers behind a load
  // balancer, Alice may be connected to server 1 and Bob to server 2.
  // io.to(room).emit() on server 1 publishes the event on Redis pub/sub;
  // every server receives it and delivers to its own sockets in that room.
  // A pub/sub connection cannot run normal commands, hence two duplicates.
  const pubClient = redisClient.duplicate();
  const subClient = redisClient.duplicate();
  await Promise.all([pubClient.connect(), subClient.connect()]);
  io.adapter(createAdapter(pubClient, subClient, { key: `${env.CHANNEL_PREFIX}socket.io` }));

  // Runs once per connection, before 'connection': reject sockets without a valid JWT.
  io.use(async (socket, next) => {
    const token = socket.handshake.auth?.token;
    if (!token) return next(new Error('No token'));
    try {
      socket.data.user = await verifyAccessToken(token);
      next();
    } catch {
      // The client refreshes its access token and reconnects on this error.
      next(new Error('Invalid token'));
    }
  });

  io.on('connection', async (rawSocket) => {
    const socket = rawSocket as AuthSocket;
    const { user } = socket.data;
    logger.info(`${user.username} connected`);

    // Register handlers first, so events sent right after connecting are not lost
    // while the awaits below run.
    registerMessageHandlers(io, socket);
    registerConversationHandlers(socket);

    try {
      // Personal room for notifications, plus one room per conversation.
      await socket.join(userRoom(user.id));
      const conversationIds = await listConversationIds(user.id);
      await socket.join(conversationIds.map(conversationRoom));

      await registerPresenceHandlers(io, socket);
    } catch (err) {
      logger.error({ err: err }, `Socket setup failed for ${user.username}`);
      socket.disconnect(true);
    }

    socket.on('disconnect', () => logger.info(`${user.username} disconnected`));
  });

  setIO(io);
  const closeAdapter = async () => {
    await Promise.allSettled([pubClient.quit(), subClient.quit()]);
  };
  return { io, closeAdapter };
};
