const { Router } = require('express');
const { rateLimit } = require('express-rate-limit');
const validate = require('../middleware/validate');
const { requireAuth } = require('../middleware/auth');
const schemas = require('../validators/schemas');
const controller = require('../controllers/authController');
const env = require('../config/env');

const router = Router();

// Slow down password guessing; disabled in tests so suites can register many users.
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 30,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  skip: () => env.isTest,
  message: { error: { message: 'Too many attempts, try again in a few minutes' } },
});

router.post('/register', authLimiter, validate(schemas.register), controller.register);
router.post('/login', authLimiter, validate(schemas.login), controller.login);
router.get('/me', requireAuth, controller.me);

module.exports = router;
