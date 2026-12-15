const mongoose = require('mongoose');
const { ORDER_STATUSES } = require('../config/constants');

const { ObjectId } = mongoose.Schema.Types;

const PAYMENT_STATUSES = ['unpaid', 'paid', 'refund_pending', 'refunded', 'refund_failed'];

const itemSchema = new mongoose.Schema(
  {
    product: { type: ObjectId, ref: 'Product', required: true },
    name: { type: String, required: true },
    slug: { type: String, required: true },
    image: { type: String, default: null },
    price: { type: Number, required: true, min: 1 },
    quantity: { type: Number, required: true, min: 1 },
    lineTotal: { type: Number, required: true, min: 1 },
  },
  { _id: false }
);

const addressSchema = new mongoose.Schema(
  {
    fullName: { type: String, required: true },
    phone: { type: String, required: true },
    line1: { type: String, required: true },
    line2: { type: String, default: '' },
    city: { type: String, required: true },
    state: { type: String, required: true },
    postalCode: { type: String, required: true },
  },
  { _id: false }
);

const historySchema = new mongoose.Schema(
  {
    status: { type: String, enum: ORDER_STATUSES, required: true },
    at: { type: Date, default: Date.now },
    by: { type: ObjectId, ref: 'User', default: null }, // null = system
  },
  { _id: false }
);

const paymentSchema = new mongoose.Schema(
  {
    status: { type: String, enum: PAYMENT_STATUSES, default: 'unpaid' },
    razorpayOrderId: String,
    razorpayPaymentId: String,
    paidAt: Date,
    refundId: String,
    refundedAt: Date,
  },
  { _id: false }
);

const orderSchema = new mongoose.Schema(
  {
    user: { type: ObjectId, ref: 'User', required: true },
    items: {
      type: [itemSchema],
      validate: [(v) => v.length > 0, 'An order needs at least one item'],
    },
    shippingAddress: { type: addressSchema, required: true },
    subtotal: { type: Number, required: true, min: 1 },
    shippingFee: { type: Number, required: true, min: 0 },
    totalAmount: { type: Number, required: true, min: 1 },
    status: { type: String, enum: ORDER_STATUSES, default: 'pending_payment' },
    statusHistory: { type: [historySchema], default: [] },
    payment: { type: paymentSchema, default: () => ({}) },
    expiresAt: { type: Date, required: true }, // iske baad unpaid order cancel
    idempotencyKey: { type: String, required: true },
  },
  {
    timestamps: true,
    toJSON: {
      virtuals: true,
      versionKey: false,
      transform: (doc, ret) => {
        delete ret._id;
        delete ret.idempotencyKey;
        return ret;
      },
    },
  }
);

orderSchema.index({ user: 1, idempotencyKey: 1 }, { unique: true });
orderSchema.index({ user: 1, createdAt: -1 });
orderSchema.index({ status: 1, createdAt: -1 });
orderSchema.index({ status: 1, expiresAt: 1 }); // expiry job ke liye

// Ek Razorpay order/payment sirf ek hi hamare order se jud sakta hai
const onlyStrings = (field) => ({ unique: true, partialFilterExpression: { [field]: { $type: 'string' } } });
orderSchema.index({ 'payment.razorpayOrderId': 1 }, onlyStrings('payment.razorpayOrderId'));
orderSchema.index({ 'payment.razorpayPaymentId': 1 }, onlyStrings('payment.razorpayPaymentId'));
orderSchema.index({ 'payment.paidAt': 1, status: 1 }); // revenue stats: paidAt range + status
orderSchema.index({ createdAt: 1 });                    // orders-by-status stats

module.exports = mongoose.model('Order', orderSchema);
module.exports.PAYMENT_STATUSES = PAYMENT_STATUSES;