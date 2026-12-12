import { Response } from 'express';
import { AuthRequest, currentUser } from '../../middleware/auth';
import * as conversationService from './conversation.service';

export const create = async (req: AuthRequest, res: Response) => {
  const { conversation, created } = await conversationService.createConversation(
    currentUser(req).id,
    req.body ?? {},
  );
  // 201 for a new chat, 200 when an existing direct chat was returned.
  res.status(created ? 201 : 200).json(conversation);
};

export const list = async (req: AuthRequest, res: Response) => {
  res.json(await conversationService.listConversations(currentUser(req).id));
};

export const addMember = async (req: AuthRequest<{ id: string }>, res: Response) => {
  res.json(
    await conversationService.addMember(req.params.id, currentUser(req).id, req.body?.userId),
  );
};

export const removeMember = async (
  req: AuthRequest<{ id: string; userId: string }>,
  res: Response,
) => {
  res.json(
    await conversationService.removeMember(req.params.id, currentUser(req).id, req.params.userId),
  );
};
