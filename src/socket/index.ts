import { Server as HttpServer } from 'http';
import { Server, Socket } from 'socket.io';
import jwt from 'jsonwebtoken';
import { Conversation } from '../modules/conversations/conversation.model';
import { saveMessage } from '../modules/messages/message.service';
import { redisClient } from '../config/db';
import { publishNotification } from '../modules/notifications/notification.service';

interface AuthSocket extends Socket {
  user?: { id: string; username: string };
}

export const initSocket = (httpServer: HttpServer) => {
  const io = new Server(httpServer, {
    cors: { origin: '*', methods: ['GET', 'POST'] },
  });

  // Authenticate socket connections using JWT
  io.use((socket: AuthSocket, next) => {
    const token = socket.handshake.auth.token;
    if (!token) return next(new Error('No token'));

    try {
      const payload = jwt.verify(token, process.env.JWT_SECRET || 'secret') as { id: string; username: string };
      socket.user = payload;
      next();
    } catch {
      next(new Error('Invalid token'));
    }
  });

  io.on('connection', async (socket: AuthSocket) => {
    const userId = socket.user!.id;
    const username = socket.user!.username;
    console.log(`${username} connected`);

    // Set user online in Redis (expires in 60s, refreshed by heartbeat)
    await redisClient.set(`online:${userId}`, 'true', { EX: 60 });

    // Join personal notification room
    socket.join(`user:${userId}`);

    // Join all conversation rooms
    const conversations = await Conversation.find({ members: userId });
    conversations.forEach((conv) => {
      socket.join(conv._id.toString());
    });

    // Broadcast online status to all rooms
    socket.broadcast.emit('user:online', { userId, username });

    // Heartbeat to keep online status alive
    socket.on('heartbeat', async () => {
      await redisClient.set(`online:${userId}`, 'true', { EX: 60 });
    });

    // Send a message
    socket.on('message:send', async (data: { conversationId: string; text: string }, callback) => {
      try {
        const { conversationId, text } = data;
        if (!conversationId || !text) return;

        const conversation = await Conversation.findById(conversationId);
        if (!conversation || !conversation.members.some((m) => m.toString() === userId)) {
          return callback?.({ error: 'Not a member' });
        }

        const message = await saveMessage(conversationId, userId, username, text);

        // Send to all members in the conversation room
        io.to(conversationId).emit('message:new', message);

        // Update conversation timestamp
        conversation.updatedAt = new Date();
        await conversation.save();

        // Queue notifications for other members
        for (const memberId of conversation.members) {
          const mid = memberId.toString();
          if (mid === userId) continue;
          publishNotification({
            recipientId: mid,
            senderId: userId,
            senderName: username,
            type: 'message',
            conversationId,
            text: text.length > 100 ? text.substring(0, 100) + '...' : text,
          });
        }

        callback?.({ success: true, message });
      } catch (err) {
        callback?.({ error: 'Failed to send message' });
      }
    });

    // Typing indicators
    socket.on('typing:start', (data: { conversationId: string }) => {
      socket.to(data.conversationId).emit('typing:start', { userId, username, conversationId: data.conversationId });
    });

    socket.on('typing:stop', (data: { conversationId: string }) => {
      socket.to(data.conversationId).emit('typing:stop', { userId, conversationId: data.conversationId });
    });

    // Join a new conversation room (when created or added)
    socket.on('conversation:join', (conversationId: string) => {
      socket.join(conversationId);
    });

    // Get online status of users
    socket.on('users:online', async (userIds: string[], callback) => {
      const statuses: Record<string, boolean> = {};
      for (const id of userIds) {
        const online = await redisClient.get(`online:${id}`);
        statuses[id] = online === 'true';
      }
      callback?.(statuses);
    });

    // Disconnect
    socket.on('disconnect', async () => {
      console.log(`${username} disconnected`);
      await redisClient.del(`online:${userId}`);
      socket.broadcast.emit('user:offline', { userId, username });
    });
  });

  return io;
};
