const mongoose = require('mongoose');
const { ORDER_STATUSES } = require('../config/constants');

const { ObjectId } = mongoose.Schema.Types;

// Us waqt ki copy. Product badle to bhi ye nahi badlega
const itemSchema = new mongoose.Schema(
  {
    product: { type: ObjectId, ref: 'Product', required: true },
    name: { type: String, required: true },
    slug: { type: String, required: true },
    image: { type: String, default: null },
    price: { type: Number, required: true, min: 1 },     // unit price, paise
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
    idempotencyKey: { type: String, required: true },
  },
  {
    timestamps: true,
    toJSON: {
      virtuals: true,
      versionKey: false,
      transform: (doc, ret) => {
        delete ret._id;
        delete ret.idempotencyKey; // andar ki cheez
        return ret;
      },
    },
  }
);

// Ek user + ek key = ek hi order (double-click se bachav ka asli hathiyaar)
orderSchema.index({ user: 1, idempotencyKey: 1 }, { unique: true });
orderSchema.index({ user: 1, createdAt: -1 });   // "mere orders"
orderSchema.index({ status: 1, createdAt: -1 }); // admin: status se filter

module.exports = mongoose.model('Order', orderSchema);