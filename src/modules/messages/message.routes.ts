import { Router } from 'express';
import { authMiddleware } from '../../middleware/auth';
import * as messageController from './message.controller';

const router = Router();

router.get('/:conversationId/messages', authMiddleware, messageController.list);

export default router;
