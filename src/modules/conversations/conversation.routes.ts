import { Router, Response } from 'express';
import { Conversation } from './conversation.model';
import { authMiddleware, AuthRequest } from '../../middleware/auth';

const router = Router();

router.post('/', authMiddleware, async (req: AuthRequest, res: Response) => {
  try {
    const { type, name, members } = req.body;
    const userId = req.user!.id;

    if (!type || !members || !Array.isArray(members)) {
      res.status(400).json({ error: 'type and members are required' });
      return;
    }

    if (type === 'direct') {
      if (members.length !== 1) {
        res.status(400).json({ error: 'Direct chat needs exactly 1 other member' });
        return;
      }
      const existing = await Conversation.findOne({
        type: 'direct',
        members: { $all: [userId, members[0]], $size: 2 },
      });
      if (existing) {
        res.json(await existing.populate('members', '-password'));
        return;
      }
    }

    const allMembers = [userId, ...members.filter((m: string) => m !== userId)];
    const conversation = await Conversation.create({
      type,
      name: type === 'group' ? name : undefined,
      members: allMembers,
      admin: userId,
    });

    res.status(201).json(await conversation.populate('members', '-password'));
  } catch (err) {
    res.status(500).json({ error: 'Failed to create conversation' });
  }
});

router.get('/', authMiddleware, async (req: AuthRequest, res: Response) => {
  try {
    const conversations = await Conversation.find({ members: req.user!.id })
      .populate('members', '-password')
      .sort({ updatedAt: -1 });
    res.json(conversations);
  } catch (err) {
    res.status(500).json({ error: 'Failed to get conversations' });
  }
});

router.post('/:id/members', authMiddleware, async (req: AuthRequest, res: Response) => {
  try {
    const conversation = await Conversation.findById(req.params.id);
    if (!conversation) {
      res.status(404).json({ error: 'Conversation not found' });
      return;
    }
    if (conversation.admin.toString() !== req.user!.id) {
      res.status(403).json({ error: 'Only admin can add members' });
      return;
    }
    if (conversation.type !== 'group') {
      res.status(400).json({ error: 'Cannot add members to direct chat' });
      return;
    }

    const { userId } = req.body;
    if (!conversation.members.some((m) => m.toString() === userId)) {
      conversation.members.push(userId);
      await conversation.save();
    }

    res.json(await conversation.populate('members', '-password'));
  } catch (err) {
    res.status(500).json({ error: 'Failed to add member' });
  }
});

router.delete('/:id/members/:userId', authMiddleware, async (req: AuthRequest, res: Response) => {
  try {
    const conversation = await Conversation.findById(req.params.id);
    if (!conversation) {
      res.status(404).json({ error: 'Conversation not found' });
      return;
    }
    if (conversation.admin.toString() !== req.user!.id && req.params.userId !== req.user!.id) {
      res.status(403).json({ error: 'Not allowed' });
      return;
    }

    conversation.members = conversation.members.filter((m) => m.toString() !== req.params.userId) as any;
    await conversation.save();

    res.json(await conversation.populate('members', '-password'));
  } catch (err) {
    res.status(500).json({ error: 'Failed to remove member' });
  }
});

export default router;
