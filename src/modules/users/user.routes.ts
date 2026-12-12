import { Router } from 'express';
import { z } from 'zod';
import { authMiddleware } from '../../middleware/auth';
import { uploadSingle } from '../../middleware/upload';
import { idParams, validate } from '../../middleware/validate';
import * as userController from './user.controller';

const router = Router();
router.use(authMiddleware);

const updateProfileSchema = z.object({ bio: z.string().trim().max(200).optional() });

router.get('/me', userController.me);
router.patch('/me', validate({ body: updateProfileSchema }), userController.updateMe);
router.post('/me/avatar', uploadSingle('avatar'), userController.uploadAvatar);
router.get('/:id', validate({ params: idParams }), userController.getById);

export default router;
