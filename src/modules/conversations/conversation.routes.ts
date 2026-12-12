import { Router } from 'express';
import { authMiddleware } from '../../middleware/auth';
import { idParams, validate } from '../../middleware/validate';
import * as conversationController from './conversation.controller';
import {
  addMembersSchema,
  createConversationSchema,
  memberParams,
  renameSchema,
  setRoleSchema,
  transferSchema,
} from './conversation.schemas';

const router = Router();

// Every conversation route needs a logged-in user.
router.use(authMiddleware);

router.post('/', validate({ body: createConversationSchema }), conversationController.create);
router.get('/', conversationController.list);
router.patch(
  '/:id',
  validate({ params: idParams, body: renameSchema }),
  conversationController.rename,
);
router.delete('/:id', validate({ params: idParams }), conversationController.remove);

router.post(
  '/:id/members',
  validate({ params: idParams, body: addMembersSchema }),
  conversationController.addMembers,
);
router.delete(
  '/:id/members/:userId',
  validate({ params: memberParams }),
  conversationController.removeMember,
);
router.patch(
  '/:id/members/:userId/role',
  validate({ params: memberParams, body: setRoleSchema }),
  conversationController.setRole,
);
router.post(
  '/:id/transfer-ownership',
  validate({ params: idParams, body: transferSchema }),
  conversationController.transferOwnership,
);

export default router;
