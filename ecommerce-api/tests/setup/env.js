const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '..', '.env'), quiet: true });

const TEST_DB = 'ecommerce-test';

// .env ke MONGO_URI mein se database ka naam badalke ecommerce-test kar do
function toTestUri(uri) {
  const m = /^(mongodb(?:\+srv)?:\/\/[^/?]+)\/?([^?]*)(\?.*)?$/.exec(uri || '');
  if (!m) throw new Error('MONGO_URI is missing or unreadable in .env (tests need it to build the test URI)');
  return `${m[1]}/${TEST_DB}${m[3] || ''}`;
}

process.env.MONGO_URI = toTestUri(process.env.MONGO_URI);
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-only-secret-test-only-secret-1234567890';

Object.assign(process.env, {
  NODE_ENV: 'test',
  PAYMENT_GATEWAY: 'mock',
  CORS_ORIGIN: 'http://localhost:5173',
  RATE_LIMIT_ENABLED: 'false', // sirf rateLimit.test.js ise on karta hai
  STATS_CACHE_TTL_SECONDS: '0',
  ORDER_EXPIRY_MINUTES: '30',
  LOG_LEVEL: 'silent',
});