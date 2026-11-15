import { Router } from 'express';
import { login, me } from '../controllers/authController.js';
import { requireAuth } from '../middleware/authMiddleware.js';
import { createLoginLimiter } from '../middleware/loginLimiter.js';

const router = Router();

router.post('/login', createLoginLimiter(), login);
router.get('/me', requireAuth, me);

export default router;
