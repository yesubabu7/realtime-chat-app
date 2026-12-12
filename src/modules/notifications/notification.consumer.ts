import { Server } from 'socket.io';
import { rabbitChannel, NOTIFICATION_QUEUE } from '../../config/rabbitmq';
import { redisClient } from '../../config/redis';
import { userRoom } from '../../socket/rooms';
import { Notification } from './notification.model';
import { NotificationPayload } from './notification.publisher';
import { logger } from '../../common/logger';

// Reads the queue, stores each notification in MongoDB and, if the
// recipient is online, pushes it to them over Socket.io right away.
export const startNotificationConsumer = async (io: Server) => {
  await rabbitChannel.consume(NOTIFICATION_QUEUE, async (msg) => {
    if (!msg) return;

    let payload: NotificationPayload;
    try {
      payload = JSON.parse(msg.content.toString());
    } catch {
      // A message that can never be parsed would be redelivered forever,
      // so drop it instead of requeueing (a dead-letter queue comes later).
      logger.error('Dropping unparseable notification message');
      rabbitChannel.nack(msg, false, false);
      return;
    }

    try {
      const notification = await Notification.create({
        recipient: payload.recipientId,
        sender: payload.senderId,
        senderName: payload.senderName,
        type: payload.type,
        conversationId: payload.conversationId,
        text: payload.text,
      });

      const isOnline = await redisClient.get(`online:${payload.recipientId}`);
      if (isOnline) {
        io.to(userRoom(payload.recipientId)).emit('notification:new', {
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
      logger.error({ err: err }, 'Failed to process notification');
      rabbitChannel.nack(msg, false, true);
    }
  });

  logger.info('Notification consumer started');
};
