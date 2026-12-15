const { rateLimit, ipKeyGenerator } = require('express-rate-limit');
const env = require('../config/env');
const AppError = require('../utils/AppError');

const enabled = env.RATE_LIMIT_ENABLED ?? (env.NODE_ENV === 'production');
const windowMs = env.RATE_LIMIT_WINDOW_MINUTES * 60 * 1000;

// IPv6 ke liye library ka helper (agar is version mein hai)
const ipOf = (req) => {
  const ip = req.ip || 'unknown';
  return typeof ipKeyGenerator === 'function' ? ipKeyGenerator(ip) : ip;
};

function createLimiter({ limit, message, keyGenerator, skipSuccessfulRequests = false }) {
  if (!enabled) return (req, res, next) => next(); // band hai: kuch nahi karta

  return rateLimit({
    windowMs,
    limit,
    standardHeaders: 'draft-6', // RateLimit-Limit / -Remaining / -Reset headers
    legacyHeaders: false,
    skipSuccessfulRequests,
    ...(keyGenerator && { keyGenerator }),
    // Hamare error handler se jaye, taaki response ka shape baaki errors jaisa rahe
    handler: (req, res, next) => next(new AppError(message, 429)),
  });
}

const apiLimiter = createLimiter({
  limit: env.RATE_LIMIT_API_MAX,
  message: 'Too many requests. Please slow down and try again later',
});

const authLimiter = createLimiter({
  limit: env.RATE_LIMIT_AUTH_MAX,
  message: 'Too many sign-in attempts from this network. Please try again later',
});

// Sirf FAIL hue logins ginte hain. Key = IP + email
const loginFailLimiter = createLimiter({
  limit: env.RATE_LIMIT_LOGIN_FAIL_MAX,
  skipSuccessfulRequests: true,
  message: 'Too many failed login attempts. Please try again later',
  keyGenerator: (req) =>
    `${ipOf(req)}|${String(req.body?.email ?? '').trim().toLowerCase().slice(0, 100)}`,
});

// authenticate ke BAAD lagta hai, to key user id hai
const checkoutLimiter = createLimiter({
  limit: env.RATE_LIMIT_CHECKOUT_MAX,
  message: 'Too many checkout attempts. Please wait a few minutes',
  keyGenerator: (req) => (req.user ? `user:${req.user.id}` : ipOf(req)),
});

module.exports = { apiLimiter, authLimiter, loginFailLimiter, checkoutLimiter };