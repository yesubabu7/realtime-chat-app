import { Router } from 'express';
import { authMiddleware, optionalAuth } from '../../middleware/auth';
import { authLimiter, emailLimiter } from '../../middleware/rateLimit';
import { validate } from '../../middleware/validate';
import * as authController from './auth.controller';
import {
  forgotPasswordSchema,
  loginSchema,
  registerSchema,
  resetPasswordSchema,
  searchUsersQuery,
  sessionParams,
} from './auth.schemas';

const router = Router();

router.post('/register', authLimiter, validate({ body: registerSchema }), authController.register);
router.post('/login', authLimiter, validate({ body: loginSchema }), authController.login);
router.post('/refresh', authController.refresh);
router.post('/logout', optionalAuth, authController.logout);
router.post('/logout-all', authMiddleware, authController.logoutAll);

router.post(
  '/forgot-password',
  emailLimiter,
  validate({ body: forgotPasswordSchema }),
  authController.forgotPassword,
);
router.post(
  '/reset-password',
  validate({ body: resetPasswordSchema }),
  authController.resetPassword,
);

router.get('/me', authMiddleware, authController.me);
router.get(
  '/users',
  authMiddleware,
  validate({ query: searchUsersQuery }),
  authController.searchUsers,
);
router.get('/sessions', authMiddleware, authController.listSessions);
router.delete(
  '/sessions/:sessionId',
  authMiddleware,
  validate({ params: sessionParams }),
  authController.revokeSession,
);

export default router;
