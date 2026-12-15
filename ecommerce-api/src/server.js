const mongoose = require('mongoose');
const env = require('./config/env');
const connectDB = require('./config/db');
const app = require('./app');
const { startExpiryJob } = require('./jobs/expireOrders');

async function start() {
  await connectDB();

  await Promise.all(Object.values(mongoose.models).map((m) => m.init()));
  console.log('Indexes ready');

  const server = app.listen(env.PORT, () => {
    console.log(`Server on http://localhost:${env.PORT} (${env.NODE_ENV})`);
  });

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
  console.error('Startup failed:', err.message);
  process.exit(1);
});