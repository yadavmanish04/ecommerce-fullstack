const pino = require('pino');
const env = require('./env');

// Ye cheezein logs mein kabhi nahi jaani chahiye
const REDACT_PATHS = [
  'req.headers.authorization',
  'req.headers.cookie',
  'req.headers["x-razorpay-signature"]',
  'res.headers["set-cookie"]',
];

const logger = pino({
  level: env.LOG_LEVEL ?? (env.NODE_ENV === 'test' ? 'silent' : 'info'),
  redact: { paths: REDACT_PATHS, censor: '[redacted]' },
  // Development mein padhne layak rang-birangi lines, production mein JSON
  ...(env.NODE_ENV === 'development' && {
    transport: {
      target: 'pino-pretty',
      options: {
        colorize: true,
        translateTime: 'HH:MM:ss',
        ignore: 'pid,hostname,req.headers,res.headers,req.remoteAddress,req.remotePort',
      },
    },
  }),
});

module.exports = { logger, REDACT_PATHS };