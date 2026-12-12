import { AppError } from '../../common/AppError';
import { storage } from '../../common/storage';
import { realtime } from '../../socket/emitter';
import { recordMessageSent } from '../admin/dailyStat.model';
import { TokenPayload } from '../auth/token';
import { Conversation, IConversation, roleOf } from '../conversations/conversation.model';
import { getConversationForMember, recordLastMessage } from '../conversations/conversation.service';
import { markConversationRead } from '../notifications/notification.service';
import { publishNotification } from '../notifications/notification.publisher';
import { Attachment, Upload } from '../uploads/upload.model';
import { claimUpload, findUploads, toAttachment } from '../uploads/upload.service';
import {
  findMessage,
  findMessages,
  insertMessage,
  markMessageDeleted,
  MessageRow,
  newMessageId,
  parseMessageId,
  setReaction,
  updateMessageText,
} from './message.repository';
import { ListMessagesQuery } from './message.schemas';

const MAX_MESSAGE_LENGTH = 5000;
const PREVIEW_LENGTH = 100;
const MAX_PINS = 10;

// What clients receive: the stored row plus a fresh signed attachment link.
export interface Message extends Omit<MessageRow, 'attachmentId'> {
  attachment?: Attachment;
}

const preview = (text: string) =>
  text.length > PREVIEW_LENGTH ? `${text.slice(0, PREVIEW_LENGTH)}...` : text;

// Attachments are looked up in one $in query per page, not one per message.
const toMessages = async (rows: MessageRow[]): Promise<Message[]> => {
  const uploads = await findUploads(rows.flatMap((r) => (r.attachmentId ? [r.attachmentId] : [])));
  const byId = new Map(uploads.map((u) => [String(u._id), toAttachment(u)]));
  return rows.map(({ attachmentId, ...row }) => ({
    ...row,
    attachment: attachmentId ? byId.get(attachmentId) : undefined,
  }));
};

const getExistingMessage = async (conversationId: string, messageId: string) => {
  let row: MessageRow | undefined;
  try {
    row = await findMessage(conversationId, messageId);
  } catch {
    throw AppError.badRequest('Invalid message id');
  }
  if (!row) throw AppError.notFound('Message not found');
  return row;
};

const validateText = (raw: unknown, required: boolean) => {
  const text = typeof raw === 'string' ? raw.trim() : '';
  if (required && !text) throw AppError.badRequest('Message text is required');
  if (text.length > MAX_MESSAGE_LENGTH) {
    throw AppError.badRequest(`Message is longer than ${MAX_MESSAGE_LENGTH} characters`);
  }
  return text;
};

export const getMessages = async (
  conversationId: string,
  userId: string,
  { limit, before }: ListMessagesQuery,
) => {
  await getConversationForMember(conversationId, userId);
  let cursor;
  if (before) {
    try {
      cursor = parseMessageId(before);
    } catch {
      throw AppError.badRequest('Invalid "before" cursor');
    }
  }
  return toMessages(await findMessages(conversationId, limit, cursor));
};

export interface SendMessageInput {
  conversationId: string;
  text?: unknown;
  replyToId?: string;
  attachmentId?: string;
}

// The whole "send a message" use case: check access, resolve the reply and
// attachment, store, update the conversation, queue notifications.
export const sendMessage = async (sender: TokenPayload, input: SendMessageInput) => {
  const { conversationId } = input;
  const text = validateText(input.text, !input.attachmentId);
  const conversation = await getConversationForMember(conversationId, sender.id);

  let replyTo: MessageRow['replyTo'];
  if (input.replyToId) {
    const original = await getExistingMessage(conversationId, input.replyToId);
    replyTo = {
      messageId: original.messageId,
      senderName: original.senderName,
      text: original.deleted ? 'Deleted message' : preview(original.text || 'Attachment'),
    };
  }

  const messageId = newMessageId();
  const upload = input.attachmentId
    ? await claimUpload(input.attachmentId, sender.id, conversationId, messageId.toString())
    : undefined;

  const row = await insertMessage({
    messageId,
    conversationId,
    senderId: sender.id,
    senderName: sender.username,
    text,
    replyTo,
    attachmentId: upload ? String(upload._id) : undefined,
  });
  const { attachmentId: _ignored, ...rest } = row;
  const message: Message = { ...rest, attachment: upload ? toAttachment(upload) : undefined };

  const summary = text || `📎 ${upload?.originalName ?? 'Attachment'}`;
  await Promise.all([
    recordLastMessage(conversationId, {
      messageId: message.messageId,
      senderId: sender.id,
      senderName: sender.username,
      text: preview(summary),
      createdAt: message.createdAt,
    }),
    recordMessageSent(sender.id),
    // Sending a message means you have read everything before it.
    updateReceipt(conversation, sender.id, 'readUpTo', message.createdAt),
  ]);

  for (const memberId of conversation.members.map(String)) {
    if (memberId === sender.id) continue;
    publishNotification({
      recipientId: memberId,
      senderId: sender.id,
      senderName: sender.username,
      type: 'message',
      conversationId,
      text: preview(summary),
    });
  }

  return message;
};

// Keep the conversation list preview honest after an edit or delete.
const refreshPreviewIfLast = async (
  conversation: IConversation,
  messageId: string,
  text: string,
) => {
  if (conversation.lastMessage?.messageId !== messageId) return;
  await Conversation.updateOne(
    { _id: conversation._id, 'lastMessage.messageId': messageId },
    { $set: { 'lastMessage.text': preview(text) } },
    { timestamps: false },
  );
};

const broadcastUpdated = async (conversationId: string, messageId: string) => {
  const row = await findMessage(conversationId, messageId);
  const [message] = await toMessages(row ? [row] : []);
  realtime.toConversation(conversationId, 'message:updated', message);
  return message;
};

export const editMessage = async (
  user: TokenPayload,
  conversationId: string,
  messageId: string,
  rawText: unknown,
) => {
  const conversation = await getConversationForMember(conversationId, user.id);
  const row = await getExistingMessage(conversationId, messageId);
  if (row.senderId !== user.id) throw AppError.forbidden('You can only edit your own messages');
  if (row.deleted) throw AppError.badRequest('Message was deleted');

  const text = validateText(rawText, !row.attachmentId);
  await updateMessageText(conversationId, messageId, text);
  await refreshPreviewIfLast(conversation, messageId, text || 'Attachment');
  return broadcastUpdated(conversationId, messageId);
};

export const deleteMessage = async (
  user: TokenPayload,
  conversationId: string,
  messageId: string,
) => {
  const conversation = await getConversationForMember(conversationId, user.id);
  const row = await getExistingMessage(conversationId, messageId);
  if (row.deleted) return;

  // Your own messages always; in groups, admins and the owner can remove
  // anyone's (moderation).
  const role = roleOf(conversation, user.id);
  const canModerate = conversation.type === 'group' && (role === 'owner' || role === 'admin');
  if (row.senderId !== user.id && !canModerate) {
    throw AppError.forbidden('You cannot delete this message');
  }

  await markMessageDeleted(conversationId, messageId);
  if (row.attachmentId) {
    const upload = await Upload.findByIdAndDelete(row.attachmentId);
    if (upload) {
      await storage.remove(upload.key);
      if (upload.thumbnailKey) await storage.remove(upload.thumbnailKey);
    }
  }
  await Conversation.updateOne(
    { _id: conversationId },
    { $pull: { pinned: { messageId } } },
    { timestamps: false },
  );
  await refreshPreviewIfLast(conversation, messageId, 'This message was deleted');
  return broadcastUpdated(conversationId, messageId);
};

const EMOJI_MAX_LENGTH = 16;

export const reactToMessage = async (
  user: TokenPayload,
  conversationId: string,
  messageId: string,
  emoji: unknown,
) => {
  if (emoji !== null && (typeof emoji !== 'string' || !emoji || emoji.length > EMOJI_MAX_LENGTH)) {
    throw AppError.badRequest('Invalid reaction');
  }
  await getConversationForMember(conversationId, user.id);
  const row = await getExistingMessage(conversationId, messageId);
  if (row.deleted) throw AppError.badRequest('Message was deleted');

  await setReaction(conversationId, messageId, user.id, emoji as string | null);
  return broadcastUpdated(conversationId, messageId);
};

// ---- Read / delivered receipts ----------------------------------------------
// Receipt, pin and preview writes pass { timestamps: false }: the list is
// sorted by updatedAt, and only a new message should move a chat to the top.

// $max only ever moves the mark forward, atomically. An old "read" event that
// arrives late (or out of order from another tab) cannot move it backwards.
const updateReceipt = (
  conversation: IConversation | string,
  userId: string,
  field: 'readUpTo' | 'deliveredUpTo',
  upTo: Date,
) => {
  const id = typeof conversation === 'string' ? conversation : conversation._id;
  const update: Record<string, Date> = { [`receipts.${userId}.${field}`]: upTo };
  // Read implies delivered.
  if (field === 'readUpTo') update[`receipts.${userId}.deliveredUpTo`] = upTo;
  return Conversation.updateOne({ _id: id }, { $max: update }, { timestamps: false });
};

export const markReceipt = async (
  userId: string,
  conversationId: string,
  messageId: string,
  kind: 'read' | 'delivered',
) => {
  let upTo: Date;
  try {
    upTo = parseMessageId(messageId).getDate();
  } catch {
    throw AppError.badRequest('Invalid message id');
  }
  await updateReceipt(conversationId, userId, kind === 'read' ? 'readUpTo' : 'deliveredUpTo', upTo);
  if (kind === 'read') await markConversationRead(userId, conversationId);

  const doc = await Conversation.findById(conversationId, { [`receipts.${userId}`]: 1 }).lean();
  const receipt = (doc?.receipts as Record<string, unknown> | undefined)?.[userId] ?? {};
  realtime.toConversation(conversationId, 'receipt:updated', {
    conversationId,
    userId,
    ...receipt,
  });
};

// ---- Pins ---------------------------------------------------------------------

const canPin = (conversation: IConversation, userId: string) => {
  const role = roleOf(conversation, userId);
  return conversation.type === 'direct' || role === 'owner' || role === 'admin';
};

export const pinMessage = async (user: TokenPayload, conversationId: string, messageId: string) => {
  const conversation = await getConversationForMember(conversationId, user.id);
  if (!canPin(conversation, user.id)) throw AppError.forbidden('Only group admins can pin');
  const row = await getExistingMessage(conversationId, messageId);
  if (row.deleted) throw AppError.badRequest('Message was deleted');
  if (conversation.pinned.some((p) => p.messageId === messageId)) return conversation.pinned;
  if (conversation.pinned.length >= MAX_PINS) {
    throw AppError.badRequest(`At most ${MAX_PINS} pinned messages`);
  }

  const updated = await Conversation.findByIdAndUpdate(
    conversationId,
    {
      $push: {
        pinned: {
          messageId,
          senderName: row.senderName,
          text: preview(row.text || 'Attachment'),
          pinnedBy: user.id,
          pinnedAt: new Date(),
        },
      },
    },
    { new: true, timestamps: false },
  );
  realtime.toConversation(conversationId, 'conversation:pins', {
    conversationId,
    pinned: updated!.pinned,
  });
  return updated!.pinned;
};

export const unpinMessage = async (
  user: TokenPayload,
  conversationId: string,
  messageId: string,
) => {
  const conversation = await getConversationForMember(conversationId, user.id);
  if (!canPin(conversation, user.id)) throw AppError.forbidden('Only group admins can unpin');
  const updated = await Conversation.findByIdAndUpdate(
    conversationId,
    { $pull: { pinned: { messageId } } },
    { new: true, timestamps: false },
  );
  realtime.toConversation(conversationId, 'conversation:pins', {
    conversationId,
    pinned: updated!.pinned,
  });
  return updated!.pinned;
};
