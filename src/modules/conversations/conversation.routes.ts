import { Router } from 'express';
import { authMiddleware } from '../../middleware/auth';
import * as conversationController from './conversation.controller';

const router = Router();

// Every conversation route needs a logged-in user.
router.use(authMiddleware);

router.post('/', conversationController.create);
router.get('/', conversationController.list);
router.post('/:id/members', conversationController.addMember);
router.delete('/:id/members/:userId', conversationController.removeMember);

export default router;
