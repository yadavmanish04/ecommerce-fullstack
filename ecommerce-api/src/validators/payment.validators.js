const { z } = require('zod');

const objectId = z.string().regex(/^[a-f\d]{24}$/i, 'Invalid id');

// Sirf orderId. Amount client se kabhi nahi
const createPaymentSchema = z.object({ orderId: objectId });

// Razorpay Checkout ye 3 cheezein deta hai
const verifyPaymentSchema = z.object({
  razorpay_order_id: z.string().regex(/^order_[A-Za-z0-9_]{1,40}$/, 'Invalid razorpay_order_id'),
  razorpay_payment_id: z.string().regex(/^pay_[A-Za-z0-9_]{1,40}$/, 'Invalid razorpay_payment_id'),
  razorpay_signature: z.string().regex(/^[a-f0-9]{64}$/, 'Invalid razorpay_signature'),
});

module.exports = { createPaymentSchema, verifyPaymentSchema };