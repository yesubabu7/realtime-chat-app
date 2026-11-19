import { Router, Response } from 'express';
import { authMiddleware, AuthRequest } from '../../middleware/auth';
import { Notification } from './notification.model';

const router = Router();

// GET /notifications — get user's notifications
router.get('/', authMiddleware, async (req: AuthRequest, res: Response) => {
  const notifications = await Notification.find({ recipient: req.user!.id })
    .sort({ createdAt: -1 })
    .limit(50);
  res.json(notifications);
});

// GET /notifications/unread-count — get unread count
router.get('/unread-count', authMiddleware, async (req: AuthRequest, res: Response) => {
  const count = await Notification.countDocuments({ recipient: req.user!.id, read: false });
  res.json({ count });
});

// PUT /notifications/:id/read — mark one as read
router.put('/:id/read', authMiddleware, async (req: AuthRequest, res: Response) => {
  await Notification.findOneAndUpdate(
    { _id: req.params.id as string, recipient: req.user!.id },
    { read: true }
  );
  res.json({ success: true });
});

// PUT /notifications/read-all — mark all as read
router.put('/read-all', authMiddleware, async (req: AuthRequest, res: Response) => {
  await Notification.updateMany({ recipient: req.user!.id, read: false }, { read: true });
  res.json({ success: true });
});

// PUT /notifications/read-conversation/:conversationId — mark all for a conversation as read
router.put('/read-conversation/:conversationId', authMiddleware, async (req: AuthRequest, res: Response) => {
  const result = await Notification.updateMany(
    { recipient: req.user!.id, conversationId: req.params.conversationId as string, read: false },
    { read: true }
  );
  res.json({ success: true, updated: result.modifiedCount });
});

export default router;
