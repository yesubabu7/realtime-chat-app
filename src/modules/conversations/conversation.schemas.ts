import { z } from 'zod';
import { objectId } from '../../middleware/validate';

export const createConversationSchema = z.object({
  type: z.enum(['direct', 'group']),
  name: z.string().trim().min(1).max(100).optional(),
  members: z.array(objectId).min(1).max(255),
});

export const renameSchema = z.object({
  name: z.string().trim().min(1).max(100),
});

// Accepts { userId } (what the current frontend sends) or { userIds: [...] }.
export const addMembersSchema = z
  .object({
    userId: objectId.optional(),
    userIds: z.array(objectId).min(1).max(100).optional(),
  })
  .refine((body) => body.userId || body.userIds, 'userId or userIds is required')
  .transform((body) => ({ userIds: body.userIds ?? [body.userId!] }));

export const memberParams = z.object({ id: objectId, userId: objectId });

export const setRoleSchema = z.object({ role: z.enum(['admin', 'member']) });

export const transferSchema = z.object({ userId: objectId });
