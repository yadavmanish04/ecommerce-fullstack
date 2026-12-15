const crypto = require('crypto');
const Razorpay = require('razorpay');
const env = require('./env');

// Sirf mock mode mein, jab .env mein keys na hon
const DEV_DEFAULTS = {
  keyId: 'rzp_test_mock',
  keySecret: 'mock_key_secret_dev_only',
  webhookSecret: 'mock_webhook_secret_dev_only',
};

const isMock = env.PAYMENT_GATEWAY === 'mock';

const keyId = env.RAZORPAY_KEY_ID || (isMock ? DEV_DEFAULTS.keyId : undefined);
const keySecret = env.RAZORPAY_KEY_SECRET || (isMock ? DEV_DEFAULTS.keySecret : undefined);
const webhookSecret = env.RAZORPAY_WEBHOOK_SECRET || (isMock ? DEV_DEFAULTS.webhookSecret : undefined);
const isConfigured = Boolean(keyId && keySecret);

if (env.NODE_ENV === 'production' && keyId?.startsWith('rzp_test_')) {
  console.warn('⚠️  Razorpay TEST keys are being used in production');
}

// Gateway ke dhime jawab par server atak na jaye
async function withTimeout(promise, ms = 15000) {
  let timer;
  try {
    return await Promise.race([
      promise,
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error('Payment gateway timed out')), ms);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

// Razorpay SDK Error nahi, plain object throw karta hai
const toError = (err) => new Error(err?.error?.description || err?.message || 'Payment gateway error');

const client = !isMock && isConfigured ? new Razorpay({ key_id: keyId, key_secret: keySecret }) : null;

const realGateway = {
  async createOrder({ amount, receipt, notes }) {
    try {
      return await withTimeout(client.orders.create({ amount, currency: 'INR', receipt, notes }));
    } catch (err) {
      throw toError(err);
    }
  },
  async refund(paymentId, { amount, notes }) {
    try {
      return await withTimeout(client.payments.refund(paymentId, { amount, notes }));
    } catch (err) {
      throw toError(err);
    }
  },
};

const fakeId = (prefix) => `${prefix}_mock_${crypto.randomBytes(7).toString('hex')}`;

const mockGateway = {
  async createOrder({ amount }) {
    return { id: fakeId('order'), amount, currency: 'INR', status: 'created' };
  },
  async refund(paymentId, { amount }) {
    // Test ke liye: payment id mein "refundfail" ho to refund fail hota hai
    if (paymentId.includes('refundfail')) throw new Error('Mock refund failure');
    return { id: fakeId('rfnd'), payment_id: paymentId, amount, status: 'processed' };
  },
};

module.exports = {
  gateway: isMock ? mockGateway : realGateway,
  isMock,
  isConfigured,
  keyId,
  keySecret,
  webhookSecret,
  DEV_DEFAULTS,
};