import {
  rabbitChannel,
  NOTIFICATION_EXCHANGE,
  NOTIFICATION_ROUTING_KEY,
} from '../../config/rabbitmq';
import { NotificationType } from './notification.model';

export interface NotificationPayload {
  recipientId: string;
  senderId: string;
  senderName: string;
  type: NotificationType;
  conversationId: string;
  text: string;
}

// Fire-and-forget: the sender does not wait for notifications to be stored.
// `persistent` keeps the message on disk if RabbitMQ restarts.
export const publishNotification = (payload: NotificationPayload) => {
  rabbitChannel.publish(
    NOTIFICATION_EXCHANGE,
    NOTIFICATION_ROUTING_KEY,
    Buffer.from(JSON.stringify(payload)),
    { persistent: true },
  );
};
