import { Router } from 'express';
import { authMiddleware } from '../../middleware/auth';
import { validate } from '../../middleware/validate';
import * as messageController from './message.controller';
import { conversationParams, listMessagesQuery } from './message.schemas';

const router = Router();

router.get(
  '/:conversationId/messages',
  authMiddleware,
  validate({ params: conversationParams, query: listMessagesQuery }),
  messageController.list,
);

export default router;
