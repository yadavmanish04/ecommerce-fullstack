const mongoose = require('mongoose');
const env = require('../config/env');
const Order = require('../models/Order');
const Cart = require('../models/Cart');
const Product = require('../models/Product');
const AppError = require('../utils/AppError');
const { SHIPPING, ORDER_TRANSITIONS } = require('../config/constants');
const paymentService = require('./payment.service');

const TX_OPTIONS = {
  readConcern: { level: 'snapshot' },
  writeConcern: { w: 'majority' },
  readPreference: 'primary',
};

const shippingFor = (subtotal) => (subtotal >= SHIPPING.FREE_ABOVE ? 0 : SHIPPING.FLAT_FEE);

// ---------- Create ----------

async function create(userId, { shippingAddress, idempotencyKey }) {
  const existing = await Order.findOne({ user: userId, idempotencyKey });
  if (existing) return { order: existing, replayed: true };

  try {
    return await mongoose.connection.transaction(async (session) => {
      const dup = await Order.findOne({ user: userId, idempotencyKey }).session(session);
      if (dup) return { order: dup, replayed: true };

      const cart = await Cart.findOne({ user: userId }).session(session);
      if (!cart || cart.items.length === 0) throw new AppError('Your cart is empty', 400);

      const products = await Product.find({
        _id: { $in: cart.items.map((i) => i.product) },
      }).session(session);
      const byId = new Map(products.map((p) => [String(p._id), p]));

      const problems = [];
      const lines = [];
      for (const item of cart.items) {
        const p = byId.get(String(item.product));

        if (!p || !p.isActive) {
          problems.push({
            productId: String(item.product),
            issue: 'unavailable',
            message: 'This product is no longer available',
          });
          continue;
        }
        if (p.stock < item.quantity) {
          problems.push({
            productId: String(p._id),
            name: p.name,
            issue: p.stock === 0 ? 'out_of_stock' : 'insufficient_stock',
            message: p.stock === 0 ? 'Out of stock' : `Only ${p.stock} left`,
          });
          continue;
        }

        lines.push({
          product: p._id,
          name: p.name,
          slug: p.slug,
          image: p.images[0]?.url ?? null,
          price: p.price,
          quantity: item.quantity,
          lineTotal: p.price * item.quantity,
        });
      }

      if (problems.length) {
        throw new AppError(
          'Some items in your cart cannot be ordered. Review your cart and try again',
          409,
          problems
        );
      }

      for (const line of lines) {
        const res = await Product.updateOne(
          { _id: line.product, isActive: true, stock: { $gte: line.quantity } },
          { $inc: { stock: -line.quantity } },
          { session }
        );
        if (res.modifiedCount !== 1) {
          throw new AppError('Some items in your cart cannot be ordered. Review your cart and try again', 409, [
            { productId: String(line.product), name: line.name, issue: 'insufficient_stock', message: 'Someone else just bought this' },
          ]);
        }
      }

      const subtotal = lines.reduce((sum, l) => sum + l.lineTotal, 0);
      const shippingFee = shippingFor(subtotal);

      const [order] = await Order.create(
        [
          {
            user: userId,
            items: lines,
            shippingAddress,
            subtotal,
            shippingFee,
            totalAmount: subtotal + shippingFee,
            status: 'pending_payment',
            statusHistory: [{ status: 'pending_payment', at: new Date(), by: userId }],
            expiresAt: new Date(Date.now() + env.ORDER_EXPIRY_MINUTES * 60 * 1000),
            idempotencyKey,
          },
        ],
        { session }
      );

      await Cart.updateOne({ user: userId }, { $set: { items: [] } }, { session });

      return { order, replayed: false };
    }, TX_OPTIONS);
  } catch (err) {
    if (err.code === 11000) {
      const winner = await Order.findOne({ user: userId, idempotencyKey });
      if (winner) return { order: winner, replayed: true };
    }
    throw err;
  }
}

// ---------- Cancel (customer, admin aur expiry job teeno yahi use karte hain) ----------

// "filter" jo order match kare use cancel karo, stock wapas karo, aur paid tha to refund shuru karo
async function cancelWhere(filter, actor) {
  const result = await mongoose.connection.transaction(async (session) => {
    const updated = await Order.findOneAndUpdate(
      filter,
      {
        $set: { status: 'cancelled' },
        $push: { statusHistory: { status: 'cancelled', at: new Date(), by: actor } },
      },
      { returnDocument: 'after', session }
    );
    if (!updated) return null;

    await Product.bulkWrite(
      updated.items.map((i) => ({
        updateOne: { filter: { _id: i.product }, update: { $inc: { stock: i.quantity } } },
      })),
      { session }
    );

    // Paid tha to refund claim karo (isi transaction mein, taaki cancel aur claim ek saath hon)
    let needsRefund = false;
    if (updated.payment.status === 'paid') {
      const claim = await Order.updateOne(
        { _id: updated._id, 'payment.status': 'paid' },
        { $set: { 'payment.status': 'refund_pending' } },
        { session }
      );
      needsRefund = claim.modifiedCount === 1;
    }

    return { id: updated._id, needsRefund };
  }, TX_OPTIONS);

  if (!result) return null;

  // Gateway call transaction ke BAHAR (transaction retry ho to refund do baar na chale)
  if (result.needsRefund) await paymentService.runRefund(result.id);

  return Order.findById(result.id);
}

// ---------- Status change ----------

async function changeStatus({ orderId, userId = null, to, actor, only = null }) {
  const allowedFrom =
    only?.statuses ?? Object.keys(ORDER_TRANSITIONS).filter((s) => ORDER_TRANSITIONS[s].includes(to));

  const filter = { _id: orderId, status: { $in: allowedFrom }, ...(only?.filter || {}) };
  if (userId) filter.user = userId;

  let order;
  if (to === 'cancelled') {
    order = await cancelWhere(filter, actor);
  } else {
    order = await Order.findOneAndUpdate(
      filter,
      {
        $set: { status: to },
        $push: { statusHistory: { status: to, at: new Date(), by: actor } },
      },
      { returnDocument: 'after' }
    );
  }

  if (order) return order;

  const current = await Order.findOne(
    userId ? { _id: orderId, user: userId } : { _id: orderId }
  ).select('status');
  if (!current) throw new AppError('Order not found', 404);
  throw new AppError(`Order is "${current.status}" and cannot be changed to "${to}"`, 409);
}

const cancel = (userId, orderId) =>
  changeStatus({ orderId, userId, to: 'cancelled', actor: userId });

const adminUpdateStatus = (orderId, status, adminId) =>
  changeStatus({ orderId, to: status, actor: adminId });

// ---------- Expiry ----------

// Unpaid aur expire ho chuke orders ko cancel karo. Kitni baar bhi chalao, nuksan nahi
async function expireStaleOrders(limit = 50) {
  const stale = await Order.find({ status: 'pending_payment', expiresAt: { $lt: new Date() } })
    .select('_id')
    .limit(limit)
    .lean();

  let expired = 0;
  for (const { _id } of stale) {
    try {
      // Filter mein dobara status + expiry: beech mein paid ho gaya ho to haath nahi lagayenge
      const order = await cancelWhere(
        { _id, status: 'pending_payment', expiresAt: { $lt: new Date() } },
        null // null = system
      );
      if (order) expired++;
    } catch (err) {
      console.error(`Could not expire order ${_id}:`, err.message);
    }
  }
  return expired;
}

// ---------- Read ----------

async function paginate(filter, { page, limit }, { withUser = false } = {}) {
  let query = Order.find(filter)
    .sort({ createdAt: -1, _id: -1 })
    .skip((page - 1) * limit)
    .limit(limit);
  if (withUser) query = query.populate('user', 'name email');

  const [items, total] = await Promise.all([query, Order.countDocuments(filter)]);
  return { items, pagination: { page, limit, total, totalPages: Math.ceil(total / limit) } };
}

const list = (userId, { status, ...paging }) =>
  paginate({ user: userId, ...(status && { status }) }, paging);

async function getOne(userId, orderId) {
  const order = await Order.findOne({ _id: orderId, user: userId });
  if (!order) throw new AppError('Order not found', 404);
  return order;
}

const adminList = ({ status, ...paging }) =>
  paginate(status ? { status } : {}, paging, { withUser: true });

async function adminGetOne(orderId) {
  const order = await Order.findById(orderId).populate('user', 'name email');
  if (!order) throw new AppError('Order not found', 404);
  return order;
}

module.exports = {
  create,
  list,
  getOne,
  cancel,
  adminList,
  adminGetOne,
  adminUpdateStatus,
  expireStaleOrders,
};