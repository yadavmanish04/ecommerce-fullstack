const crypto = require('crypto');
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const pinoHttp = require('pino-http');
const env = require('./config/env');
const { logger } = require('./config/logger');
const routes = require('./routes');
const paymentController = require('./controllers/payment.controller');
const noStore = require('./middleware/noStore');
const rejectUnsafeKeys = require('./middleware/rejectUnsafeKeys');
const { apiLimiter } = require('./middleware/rateLimiters');
const notFound = require('./middleware/notFound');
const errorHandler = require('./middleware/errorHandler');

const app = express();

app.disable('x-powered-by');
app.set('query parser', 'simple'); // Express 5 ka default, yahan jaan-boojh ke likha: ?a[$ne]=1 nested object nahi banega
if (env.NODE_ENV === 'production' && env.TRUST_PROXY_HOPS > 0) {
  app.set('trust proxy', env.TRUST_PROXY_HOPS);
}

// ---------- Logging + request id ----------
const REQUEST_ID = /^[A-Za-z0-9_-]{8,64}$/;

app.use(
  pinoHttp({
    logger,
    genReqId: (req, res) => {
      const given = req.headers['x-request-id'];
      // Client ka diya id tabhi jab saaf ho (log injection se bachav), warna naya
      const id = typeof given === 'string' && REQUEST_ID.test(given) ? given : crypto.randomUUID();
      res.setHeader('X-Request-Id', id);
      return id;
    },
    autoLogging: { ignore: (req) => req.url === '/health' },
    customLogLevel: (req, res, err) => {
      if (err || res.statusCode >= 500) return 'error';
      if (res.statusCode >= 400) return 'warn';
      return 'info';
    },
    customProps: (req) => (req.user ? { userId: req.user.id } : {}),
  })
);

// ---------- Security headers + CORS ----------
app.use(helmet());

app.use(
  cors({
    origin: env.CORS_ORIGIN.split(',').map((s) => s.trim()).filter(Boolean),
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'],
    allowedHeaders: ['Content-Type', 'Authorization', 'Idempotency-Key'],
    // Browser mein ye headers padhne ke liye "expose" karna padta hai
    exposedHeaders: [
      'Idempotent-Replayed',
      'Retry-After',
      'X-Request-Id',
      'X-Cache',
      'RateLimit-Limit',
      'RateLimit-Remaining',
      'RateLimit-Reset',
    ],
    maxAge: 600,
  })
);

// Razorpay webhook: RAW body chahiye, isliye express.json() se PEHLE.
// Rate limit se bhi pehle: Razorpay ke retries rukne nahi chahiye
app.post(
  '/api/v1/payments/webhook',
  express.raw({ type: 'application/json', limit: '100kb' }),
  paymentController.webhook
);

// ---------- Body parsing + input guard ----------
app.use(express.json({ limit: '10kb' }));
app.use(rejectUnsafeKeys);

app.get('/health', (req, res) => {
  res.json({ status: 'ok', uptime: process.uptime() });
});

// ---------- API ----------
// Private data (token, cart, orders, payments) browser ya proxy cache mein na rahe
app.use(['/api/v1/auth', '/api/v1/cart', '/api/v1/orders', '/api/v1/payments'], noStore);
app.use('/api/v1', apiLimiter, routes);

app.use(notFound);
app.use(errorHandler);

module.exports = app;