const mongoose = require('mongoose');
const env = require('./config/env');
const { logger } = require('./config/logger');
const connectDB = require('./config/db');
const app = require('./app');
const { startExpiryJob } = require('./jobs/expireOrders');

// Anjaani galti par chup-chaap aadhe kharab halat mein na chalte raho: log karo aur band ho jao
process.on('unhandledRejection', (reason) => {
  logger.fatal({ err: reason }, 'Unhandled promise rejection');
  process.exit(1);
});
process.on('uncaughtException', (err) => {
  logger.fatal({ err }, 'Uncaught exception');
  process.exit(1);
});

async function start() {
  await connectDB();

  await Promise.all(Object.values(mongoose.models).map((m) => m.init()));
  console.log('Indexes ready');

  const server = app.listen(env.PORT, () => {
    console.log(`Server on http://localhost:${env.PORT} (${env.NODE_ENV})`);
  });

  // Bahut dheeme ya adhoore requests (slowloris) server ko na atkaye
  server.headersTimeout = 30_000;
  server.requestTimeout = 120_000;

  server.on('error', (err) => {
    console.error('Server failed to start:', err.message);
    process.exit(1);
  });

  const stopJob = startExpiryJob();

  const shutdown = (signal) => {
    console.log(`${signal} received, shutting down...`);
    stopJob();
    server.close(async () => {
      await mongoose.connection.close();
      process.exit(0);
    });
  };
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

start().catch((err) => {
  logger.fatal({ err }, 'Startup failed');
  process.exit(1);
});