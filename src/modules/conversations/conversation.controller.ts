import { Response } from 'express';
import { AuthRequest, currentUser } from '../../middleware/auth';
import * as conversationService from './conversation.service';

type IdReq = AuthRequest<{ id: string }>;
type MemberReq = AuthRequest<{ id: string; userId: string }>;

export const create = async (req: AuthRequest, res: Response) => {
  const { conversation, created } = await conversationService.createConversation(
    currentUser(req),
    req.body,
  );
  // 201 for a new chat, 200 when an existing direct chat was returned.
  res.status(created ? 201 : 200).json(conversation);
};

export const list = async (req: AuthRequest, res: Response) => {
  res.json(await conversationService.listConversations(currentUser(req).id));
};

export const rename = async (req: IdReq, res: Response) => {
  res.json(await conversationService.renameGroup(req.params.id, currentUser(req), req.body.name));
};

export const addMembers = async (req: IdReq, res: Response) => {
  res.json(await conversationService.addMembers(req.params.id, currentUser(req), req.body.userIds));
};

export const removeMember = async (req: MemberReq, res: Response) => {
  const result = await conversationService.removeMember(
    req.params.id,
    currentUser(req),
    req.params.userId,
  );
  // null means the last member left and the group was deleted.
  if (result) res.json(result);
  else res.status(204).end();
};

export const setRole = async (req: MemberReq, res: Response) => {
  res.json(
    await conversationService.setMemberRole(
      req.params.id,
      currentUser(req),
      req.params.userId,
      req.body.role,
    ),
  );
};

export const transferOwnership = async (req: IdReq, res: Response) => {
  res.json(
    await conversationService.transferOwnership(req.params.id, currentUser(req), req.body.userId),
  );
};

export const remove = async (req: IdReq, res: Response) => {
  await conversationService.deleteGroup(req.params.id, currentUser(req));
  res.status(204).end();
};
