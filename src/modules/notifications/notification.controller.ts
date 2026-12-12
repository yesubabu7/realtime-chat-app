import { Response } from 'express';
import { AuthRequest, currentUser } from '../../middleware/auth';
import * as notificationService from './notification.service';

export const list = async (req: AuthRequest, res: Response) => {
  res.json(await notificationService.listNotifications(currentUser(req).id));
};

export const unreadCount = async (req: AuthRequest, res: Response) => {
  res.json({ count: await notificationService.countUnread(currentUser(req).id) });
};

export const markRead = async (req: AuthRequest<{ id: string }>, res: Response) => {
  await notificationService.markRead(currentUser(req).id, req.params.id);
  res.json({ success: true });
};

export const markAllRead = async (req: AuthRequest, res: Response) => {
  await notificationService.markAllRead(currentUser(req).id);
  res.json({ success: true });
};

export const markConversationRead = async (
  req: AuthRequest<{ conversationId: string }>,
  res: Response,
) => {
  const updated = await notificationService.markConversationRead(
    currentUser(req).id,
    req.params.conversationId,
  );
  res.json({ success: true, updated });
};
