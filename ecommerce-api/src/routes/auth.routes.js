const router = require('express').Router();
const controller = require('../controllers/auth.controller');
const validate = require('../middleware/validate');
const authenticate = require('../middleware/authenticate');
const { authLimiter, loginFailLimiter } = require('../middleware/rateLimiters');
const { signupSchema, loginSchema, googleSchema } = require('../validators/auth.validators');
router.post('/google', authLimiter, validate(googleSchema), controller.google);


router.post('/signup', authLimiter, validate(signupSchema), controller.signup);
router.post('/login', authLimiter, loginFailLimiter, validate(loginSchema), controller.login);
router.get('/me', authenticate, controller.me);

module.exports = router;