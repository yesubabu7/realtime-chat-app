import { types } from 'cassandra-driver';
import { AppError } from '../../common/AppError';
import { TokenPayload } from '../auth/token';
import { recordMessageSent } from '../admin/dailyStat.model';
import { getConversationForMember, recordLastMessage } from '../conversations/conversation.service';
import { publishNotification } from '../notifications/notification.publisher';
import { findMessages, insertMessage, Message } from './message.repository';
import { ListMessagesQuery } from './message.schemas';

const MAX_MESSAGE_LENGTH = 5000;
const NOTIFICATION_PREVIEW_LENGTH = 100;

export const getMessages = async (
  conversationId: string,
  userId: string,
  { limit, before }: ListMessagesQuery,
) => {
  await getConversationForMember(conversationId, userId);
  return findMessages(conversationId, limit, parseCursor(before));
};

const parseCursor = (before?: string) => {
  if (!before) return undefined;
  try {
    return types.TimeUuid.fromString(before);
  } catch {
    // A valid UUID, but not a time-based one.
    throw AppError.badRequest('Invalid "before" cursor');
  }
};

// The whole "send a message" use case: check access, store, bump the
// conversation, queue notifications. The socket handler only calls this.
export const sendMessage = async (
  sender: TokenPayload,
  conversationId: string,
  rawText: unknown,
): Promise<{ message: Message; memberIds: string[] }> => {
  const text = typeof rawText === 'string' ? rawText.trim() : '';
  if (!text) {
    throw AppError.badRequest('Message text is required');
  }
  if (text.length > MAX_MESSAGE_LENGTH) {
    throw AppError.badRequest(`Message is longer than ${MAX_MESSAGE_LENGTH} characters`);
  }

  const conversation = await getConversationForMember(conversationId, sender.id);
  const message = await insertMessage(conversationId, sender.id, sender.username, text);
  await Promise.all([
    recordLastMessage(conversationId, {
      messageId: message.messageId,
      senderId: message.senderId,
      senderName: message.senderName,
      text: message.text.slice(0, 200),
      createdAt: message.createdAt,
    }),
    recordMessageSent(sender.id),
  ]);

  const memberIds = conversation.members.map(String);
  const preview =
    text.length > NOTIFICATION_PREVIEW_LENGTH
      ? `${text.substring(0, NOTIFICATION_PREVIEW_LENGTH)}...`
      : text;

  for (const recipientId of memberIds) {
    if (recipientId === sender.id) continue;
    publishNotification({
      recipientId,
      senderId: sender.id,
      senderName: sender.username,
      type: 'message',
      conversationId,
      text: preview,
    });
  }

  return { message, memberIds };
};
