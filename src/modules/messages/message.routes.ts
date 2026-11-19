import { Router, Response } from 'express';
import { authMiddleware, AuthRequest } from '../../middleware/auth';
import { Conversation } from '../conversations/conversation.model';
import { getMessages } from './message.service';

const router = Router();

router.get('/:conversationId/messages', authMiddleware, async (req: AuthRequest, res: Response) => {
  try {
    const conversationId = req.params.conversationId as string;
    const limit = parseInt(req.query.limit as string) || 30;
    const before = typeof req.query.before === 'string' ? req.query.before : undefined;

    const conversation = await Conversation.findById(conversationId);
    if (!conversation) {
      res.status(404).json({ error: 'Conversation not found' });
      return;
    }
    if (!conversation.members.some((m) => m.toString() === req.user!.id)) {
      res.status(403).json({ error: 'Not a member of this conversation' });
      return;
    }

    const messages = await getMessages(conversationId, limit, before);
    res.json(messages);
  } catch (err) {
    res.status(500).json({ error: 'Failed to get messages' });
  }
});

export default router;
