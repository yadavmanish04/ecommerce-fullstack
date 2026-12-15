const mongoose = require('mongoose');
const Order = require('../models/Order');
const Cart = require('../models/Cart');
const Product = require('../models/Product');
const AppError = require('../utils/AppError');
const { SHIPPING, ORDER_TRANSITIONS } = require('../config/constants');

const TX_OPTIONS = {
  readConcern: { level: 'snapshot' },
  writeConcern: { w: 'majority' },
  readPreference: 'primary',
};

const shippingFor = (subtotal) => (subtotal >= SHIPPING.FREE_ABOVE ? 0 : SHIPPING.FLAT_FEE);

// ---------- Create ----------

async function create(userId, { shippingAddress, idempotencyKey }) {
  // Sasta pehla check: order pehle se hai to transaction shuru hi mat karo
  const existing = await Order.findOne({ user: userId, idempotencyKey });
  if (existing) return { order: existing, replayed: true };

  try {
    // Ye callback write conflict par dobara chal sakta hai.
    // Isliye andar sirf DB ka kaam. Email/payment jaisa koi side effect nahi
    return await mongoose.connection.transaction(async (session) => {
      // Parallel duplicate request retry hone par yahan pichla order dekh leti hai
      const dup = await Order.findOne({ user: userId, idempotencyKey }).session(session);
      if (dup) return { order: dup, replayed: true };

      const cart = await Cart.findOne({ user: userId }).session(session);
      if (!cart || cart.items.length === 0) throw new AppError('Your cart is empty', 400);

      const products = await Product.find({
        _id: { $in: cart.items.map((i) => i.product) },
      }).session(session);
      const byId = new Map(products.map((p) => [String(p._id), p]));

      // Pass 1: sab lines check karo aur snapshot banao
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
          price: p.price,                      // DB se, client se nahi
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

      // Pass 2: stock atomically ghatao. Ek-ek karke (transaction mein parallel nahi)
      for (const line of lines) {
        const res = await Product.updateOne(
          { _id: line.product, isActive: true, stock: { $gte: line.quantity } },
          { $inc: { stock: -line.quantity } },
          { session }
        );
        if (res.modifiedCount !== 1) {
          // Kisi aur ne beech mein le liya. Throw karne se pichle decrements bhi rollback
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
            idempotencyKey,
          },
        ],
        { session }
      );

      await Cart.updateOne({ user: userId }, { $set: { items: [] } }, { session });

      return { order, replayed: false };
    }, TX_OPTIONS);
  } catch (err) {
    // Parallel request ne usi key se order bana diya: wahi wapas do
    if (err.code === 11000) {
      const winner = await Order.findOne({ user: userId, idempotencyKey });
      if (winner) return { order: winner, replayed: true };
    }
    throw err;
  }
}

// ---------- Status change (customer cancel + admin) ----------

async function changeStatus({ orderId, userId = null, to, actor }) {
  // "to" tak kaun-kaun si halat se aa sakte hain
  const allowedFrom = Object.keys(ORDER_TRANSITIONS).filter((s) =>
    ORDER_TRANSITIONS[s].includes(to)
  );

  const filter = { _id: orderId, status: { $in: allowedFrom } };
  if (userId) filter.user = userId; // customer sirf apna order

  const update = {
    $set: { status: to },
    $push: { statusHistory: { status: to, at: new Date(), by: actor } },
  };

  let order;
  if (to === 'cancelled') {
    // Status badlo + stock wapas: dono ek transaction mein
    order = await mongoose.connection.transaction(async (session) => {
      const updated = await Order.findOneAndUpdate(filter, update, { new: true, session });
      if (!updated) return null;

      await Product.bulkWrite(
        updated.items.map((i) => ({
          updateOne: { filter: { _id: i.product }, update: { $inc: { stock: i.quantity } } },
        })),
        { session }
      );
      return updated;
    }, TX_OPTIONS);
  } else {
    order = await Order.findOneAndUpdate(filter, update, { new: true });
  }

  if (order) return order;

  // Nahi hua: order hai hi nahi, ya abhi us halat mein nahi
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
  // Dusre ka order bhi 404 (pata hi na chale ki id exist karti hai)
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

module.exports = { create, list, getOne, cancel, adminList, adminGetOne, adminUpdateStatus };