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
