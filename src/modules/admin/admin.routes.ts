import { Router } from 'express';
import { authMiddleware, requireRole } from '../../middleware/auth';
import { getStats } from './admin.service';

const router = Router();

// RBAC: logged in AND platform role 'admin'.
router.use(authMiddleware, requireRole('admin'));

router.get('/stats', async (_req, res) => {
  res.json(await getStats());
});

export default router;
