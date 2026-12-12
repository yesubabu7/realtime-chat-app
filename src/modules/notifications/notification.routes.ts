import { Router } from 'express';
import { z } from 'zod';
import { authMiddleware } from '../../middleware/auth';
import { idParams, objectId, validate } from '../../middleware/validate';
import * as notificationController from './notification.controller';

const router = Router();

router.use(authMiddleware);

router.get('/', notificationController.list);
router.get('/unread-count', notificationController.unreadCount);
router.put('/read-all', notificationController.markAllRead);
router.put(
  '/read-conversation/:conversationId',
  validate({ params: z.object({ conversationId: objectId }) }),
  notificationController.markConversationRead,
);
router.put('/:id/read', validate({ params: idParams }), notificationController.markRead);

export default router;
