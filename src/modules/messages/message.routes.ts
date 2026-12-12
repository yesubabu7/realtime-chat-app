import { Router } from 'express';
import { authMiddleware } from '../../middleware/auth';
import { uploadSingle } from '../../middleware/upload';
import { validate } from '../../middleware/validate';
import * as messageController from './message.controller';
import {
  conversationParams,
  editMessageSchema,
  listMessagesQuery,
  messageParams,
  reactSchema,
  receiptSchema,
  sendMessageSchema,
} from './message.schemas';

const router = Router();

router.use('/:conversationId', authMiddleware);

router.get(
  '/:conversationId/messages',
  validate({ params: conversationParams, query: listMessagesQuery }),
  messageController.list,
);
router.post(
  '/:conversationId/messages',
  validate({ params: conversationParams, body: sendMessageSchema }),
  messageController.send,
);
router.patch(
  '/:conversationId/messages/:messageId',
  validate({ params: messageParams, body: editMessageSchema }),
  messageController.edit,
);
router.delete(
  '/:conversationId/messages/:messageId',
  validate({ params: messageParams }),
  messageController.remove,
);
router.put(
  '/:conversationId/messages/:messageId/reaction',
  validate({ params: messageParams, body: reactSchema }),
  messageController.react,
);
router.post(
  '/:conversationId/messages/:messageId/receipt',
  validate({ params: messageParams, body: receiptSchema }),
  messageController.receipt,
);
router.post(
  '/:conversationId/pins/:messageId',
  validate({ params: messageParams }),
  messageController.pin,
);
router.delete(
  '/:conversationId/pins/:messageId',
  validate({ params: messageParams }),
  messageController.unpin,
);

// Upload first, then send a message with the returned attachmentId.
// Multer runs before validate(), so it parses the multipart body.
router.post(
  '/:conversationId/attachments',
  uploadSingle('file'),
  validate({ params: conversationParams }),
  messageController.uploadAttachment,
);

export default router;
