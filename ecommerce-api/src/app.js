const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const morgan = require('morgan');
const env = require('./config/env');
const notFound = require('./middleware/notFound');
const errorHandler = require('./middleware/errorHandler');
const routes = require('./routes');

const app = express();

app.disable('x-powered-by');
if (env.NODE_ENV === 'production') {
  app.set('trust proxy', 1); // Render jaise proxy ke peeche (sirf production mein)
}

app.use(helmet());
app.use(cors({ origin: env.CORS_ORIGIN.split(',') }));
if (env.NODE_ENV !== 'test') app.use(morgan('dev'));
app.use(express.json({ limit: '10kb' }));

app.get('/health', (req, res) => {
  res.json({ status: 'ok', uptime: process.uptime() });
});

// Aage ke phases mein yahan routes judenge:
// app.use('/api/v1/auth', authRoutes);

app.use('/api/v1', routes);

app.use(notFound);      // routes ke baad
app.use(errorHandler);  // sabse last

module.exports = app;