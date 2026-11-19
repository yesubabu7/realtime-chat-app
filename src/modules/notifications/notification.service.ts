import { rabbitChannel, redisClient } from '../../config/db';
import { Notification } from './notification.model';
import { Server } from 'socket.io';

let io: Server;

export const setNotificationIO = (socketIO: Server) => {
  io = socketIO;
};

interface NotificationPayload {
  recipientId: string;
  senderId: string;
  senderName: string;
  type: 'message' | 'group_invite' | 'group_added';
  conversationId: string;
  text: string;
}

export const publishNotification = (payload: NotificationPayload) => {
  rabbitChannel.publish(
    'notifications',
    'notify',
    Buffer.from(JSON.stringify(payload)),
    { persistent: true }
  );
};

export const startNotificationConsumer = () => {
  rabbitChannel.consume('notification_queue', async (msg) => {
    if (!msg) return;

    try {
      const payload: NotificationPayload = JSON.parse(msg.content.toString());

      const notification = await Notification.create({
        recipient: payload.recipientId,
        sender: payload.senderId,
        senderName: payload.senderName,
        type: payload.type,
        conversationId: payload.conversationId,
        text: payload.text,
      });

      // If the recipient is online, push the notification via Socket.io
      const isOnline = await redisClient.get(`online:${payload.recipientId}`);
      if (isOnline && io) {
        io.to(`user:${payload.recipientId}`).emit('notification:new', {
          _id: notification._id,
          senderName: payload.senderName,
          type: payload.type,
          text: payload.text,
          conversationId: payload.conversationId,
          read: false,
          createdAt: notification.createdAt,
        });
      }

      rabbitChannel.ack(msg);
    } catch (err) {
      console.error('Failed to process notification:', err);
      rabbitChannel.nack(msg, false, true);
    }
  });

  console.log('Notification consumer started');
};
