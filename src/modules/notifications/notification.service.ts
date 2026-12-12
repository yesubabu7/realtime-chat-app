import { isValidObjectId } from 'mongoose';
import { AppError } from '../../common/AppError';
import { Notification } from './notification.model';

const NOTIFICATION_PAGE_SIZE = 50;

export const listNotifications = (userId: string) =>
  Notification.find({ recipient: userId }).sort({ createdAt: -1 }).limit(NOTIFICATION_PAGE_SIZE);

export const countUnread = (userId: string) =>
  Notification.countDocuments({ recipient: userId, read: false });

// Filtering by recipient as well as id means a user can never mark
// someone else's notification as read, even if they guess its id.
export const markRead = async (userId: string, notificationId: string) => {
  if (!isValidObjectId(notificationId)) {
    throw AppError.badRequest('Invalid notification id');
  }
  await Notification.updateOne({ _id: notificationId, recipient: userId }, { read: true });
};

export const markAllRead = async (userId: string) => {
  await Notification.updateMany({ recipient: userId, read: false }, { read: true });
};

export const markConversationRead = async (userId: string, conversationId: string) => {
  if (!isValidObjectId(conversationId)) {
    throw AppError.badRequest('Invalid conversation id');
  }
  const result = await Notification.updateMany(
    { recipient: userId, conversationId, read: false },
    { read: true },
  );
  return result.modifiedCount;
};
