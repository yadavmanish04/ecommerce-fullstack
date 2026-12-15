const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const morgan = require('morgan');
const env = require('./config/env');
const routes = require('./routes');
const paymentController = require('./controllers/payment.controller');
const notFound = require('./middleware/notFound');
const errorHandler = require('./middleware/errorHandler');

const app = express();

app.disable('x-powered-by');
if (env.NODE_ENV === 'production') {
  app.set('trust proxy', 1);
}

app.use(helmet());
app.use(cors({ origin: env.CORS_ORIGIN.split(',').map((s) => s.trim()) }));
if (env.NODE_ENV !== 'test') app.use(morgan('dev'));

// Razorpay webhook: RAW body chahiye, isliye express.json() se PEHLE
app.post(
  '/api/v1/payments/webhook',
  express.raw({ type: 'application/json', limit: '100kb' }),
  paymentController.webhook
);

app.use(express.json({ limit: '10kb' }));

app.get('/health', (req, res) => {
  res.json({ status: 'ok', uptime: process.uptime() });
});

app.use('/api/v1', routes);

app.use(notFound);
app.use(errorHandler);

module.exports = app;