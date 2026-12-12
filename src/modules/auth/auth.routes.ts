import { Router } from 'express';
import { authMiddleware } from '../../middleware/auth';
import * as authController from './auth.controller';

const router = Router();

router.post('/register', authController.register);
router.post('/login', authController.login);
router.get('/me', authMiddleware, authController.me);
router.get('/users', authMiddleware, authController.searchUsers);

export default router;
