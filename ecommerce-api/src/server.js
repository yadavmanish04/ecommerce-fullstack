const mongoose = require('mongoose');
const env = require('./config/env');
const connectDB = require('./config/db');
const app = require('./app'); // iske saath routes aur models load ho jate hain

async function start() {
  await connectDB();

  // Indexes ban jaane tak ruko: unique wale (idempotency, ek user ka ek cart, slug) zaroori hain
  await Promise.all(Object.values(mongoose.models).map((m) => m.init()));
  console.log('Indexes ready');

  const server = app.listen(env.PORT, () => {
    console.log(`Server on http://localhost:${env.PORT} (${env.NODE_ENV})`);
  });

  server.on('error', (err) => {
    console.error('Server failed to start:', err.message);
    process.exit(1);
  });

  const shutdown = (signal) => {
    console.log(`${signal} received, shutting down...`);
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