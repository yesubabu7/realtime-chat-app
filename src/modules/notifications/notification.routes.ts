import { Router } from 'express';
import { authMiddleware } from '../../middleware/auth';
import * as notificationController from './notification.controller';

const router = Router();

router.use(authMiddleware);

router.get('/', notificationController.list);
router.get('/unread-count', notificationController.unreadCount);
router.put('/read-all', notificationController.markAllRead);
router.put('/read-conversation/:conversationId', notificationController.markConversationRead);
router.put('/:id/read', notificationController.markRead);

export default router;
