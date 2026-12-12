import { z } from 'zod';
import { objectId } from '../../middleware/validate';

export const conversationParams = z.object({ conversationId: objectId });

export const listMessagesQuery = z.object({
  // Query strings are always text: coerce "30" to 30, then cap it so one
  // request cannot ask for millions of rows.
  limit: z.coerce.number().int().min(1).max(100).default(30),
  // Cursor: the messageId (a time-based UUID) of the oldest message the client has.
  before: z.uuid().optional(),
});

export type ListMessagesQuery = z.infer<typeof listMessagesQuery>;

export const messageParams = z.object({ conversationId: objectId, messageId: z.uuid() });

export const sendMessageSchema = z.object({
  text: z.string().max(5000).optional(),
  replyToId: z.uuid().optional(),
  attachmentId: objectId.optional(),
});

export const editMessageSchema = z.object({ text: z.string().max(5000) });

export const reactSchema = z.object({
  // null removes your reaction.
  emoji: z.string().min(1).max(16).nullable(),
});

export const receiptSchema = z.object({ kind: z.enum(['read', 'delivered']) });
