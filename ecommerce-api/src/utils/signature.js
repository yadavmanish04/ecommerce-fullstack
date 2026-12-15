const crypto = require('crypto');

const hmacHex = (secret, data) => crypto.createHmac('sha256', secret).update(data).digest('hex');

// timingSafeEqual ko barabar length chahiye, warna wo throw karta hai
function safeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

// Checkout ke baad browser jo bhejta hai
const verifyPaymentSignature = ({ orderId, paymentId, signature, secret }) =>
  safeEqual(hmacHex(secret, `${orderId}|${paymentId}`), signature);

// Webhook: signature poori RAW body par hota hai
const verifyWebhookSignature = (rawBody, signature, secret) =>
  safeEqual(hmacHex(secret, rawBody), signature);

module.exports = { verifyPaymentSignature, verifyWebhookSignature };