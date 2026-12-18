const Order = require('../models/Order');
const AppError = require('../utils/AppError');
const { gateway, isConfigured, keyId, keySecret, webhookSecret } = require('../config/razorpay');
const { verifyPaymentSignature, verifyWebhookSignature } = require('../utils/signature');

function requireGateway() {
  if (!isConfigured) throw new AppError('Payments are not configured on the server', 503);
}

function assertPayable(order) {
  if (order.status === 'cancelled') throw new AppError('This order was cancelled', 409);
  if (order.status !== 'pending_payment') throw new AppError(`Order is already ${order.status}`, 409);
  if (order.expiresAt && order.expiresAt <= new Date()) {
    throw new AppError('This order has expired. Please place a new order', 409);
  }
}

// ---------- Refund ----------

// Pehle "refund_pending" claim ho chuka hona chahiye. Ye function sirf gateway ko call karta hai
async function runRefund(orderId) {
  const order = await Order.findById(orderId);
  if (!order || order.payment.status !== 'refund_pending' || !order.payment.razorpayPaymentId) return;

  try {
    const refund = await gateway.refund(order.payment.razorpayPaymentId, {
      amount: order.totalAmount,
      notes: { orderId: String(order._id), reason: 'order_cancelled' },
    });

    await Order.updateOne({ _id: order._id }, { $set: { 'payment.refundId': refund.id } });

    // "pending" ho to refund.processed webhook ka intezaar
    if (refund.status === 'processed') {
      await Order.updateOne(
        { _id: order._id, 'payment.status': 'refund_pending' },
        { $set: { 'payment.status': 'refunded', 'payment.refundedAt': new Date() } }
      );
    }
  } catch (err) {
    console.error(`Refund failed for order ${order.id}:`, err.message);
    await Order.updateOne(
      { _id: order._id, 'payment.status': 'refund_pending' },
      { $set: { 'payment.status': 'refund_failed' } }
    );
  }
}

async function retryRefund(orderId) {
  const claimed = await Order.findOneAndUpdate(
    { _id: orderId, 'payment.status': 'refund_failed' },
    { $set: { 'payment.status': 'refund_pending' } },
    { returnDocument: 'after' }
  );

  if (!claimed) {
    if (!(await Order.exists({ _id: orderId }))) throw new AppError('Order not found', 404);
    throw new AppError('This order has no failed refund to retry', 409);
  }

  await runRefund(claimed._id);
  return Order.findById(claimed._id);
}

// ---------- Order ko paid mark karna (verify aur webhook dono yahi use karte hain) ----------

async function markOrderPaid({ razorpayOrderId, razorpayPaymentId, amount }) {
  const now = new Date();

  const filter = { 'payment.razorpayOrderId': razorpayOrderId, status: 'pending_payment' };
  if (amount !== undefined) filter.totalAmount = amount; // webhook: amount bhi match ho

  // Compare-and-set: sirf ek hi caller jeetega
  const paid = await Order.findOneAndUpdate(
    filter,
    {
      $set: {
        status: 'paid',
        'payment.status': 'paid',
        'payment.razorpayPaymentId': razorpayPaymentId,
        'payment.paidAt': now,
      },
      $push: { statusHistory: { status: 'paid', at: now, by: null } },
    },
    { returnDocument: 'after' }
  );
  if (paid) return { order: paid, outcome: 'paid' };

  // Update nahi hua. Wajah dhundo
  const order = await Order.findOne({ 'payment.razorpayOrderId': razorpayOrderId });
  if (!order) return { order: null, outcome: 'unknown' };

  // Duplicate verify/webhook: pehle hi ho chuka
  if (order.payment.razorpayPaymentId === razorpayPaymentId) {
    return { order, outcome: 'already_processed' };
  }

  if (amount !== undefined && amount !== order.totalAmount) {
    console.error(`Amount mismatch on order ${order.id}: paid ${amount}, expected ${order.totalAmount}`);
    return { order, outcome: 'ignored' };
  }

  // Paisa aaya par order pehle hi cancel/expire ho chuka: auto-refund
  if (order.status === 'cancelled' && order.payment.status === 'unpaid') {
    const claimed = await Order.findOneAndUpdate(
      { _id: order._id, status: 'cancelled', 'payment.status': 'unpaid' },
      {
        $set: {
          'payment.status': 'refund_pending',
          'payment.razorpayPaymentId': razorpayPaymentId,
          'payment.paidAt': now,
        },
      },
      { returnDocument: 'after' }
    );
    if (!claimed) return { order: await Order.findById(order._id), outcome: 'already_processed' };

    await runRefund(claimed._id);
    return { order: await Order.findById(claimed._id), outcome: 'refunding' };
  }

  console.error(
    `Unexpected payment ${razorpayPaymentId} for order ${order.id} (order ${order.status}, payment ${order.payment.status})`
  );
  return { order, outcome: 'ignored' };
}

// ---------- Public functions ----------

async function createPayment(userId, orderId) {
  requireGateway();

  const order = await Order.findOne({ _id: orderId, user: userId });
  if (!order) throw new AppError('Order not found', 404);
  assertPayable(order);

  if (!order.payment.razorpayOrderId) {
    let rzp;
    try {
      rzp = await gateway.createOrder({
        amount: order.totalAmount, // DB se, client se nahi
        receipt: String(order._id),
        notes: { orderId: String(order._id) },
      });
    } catch (err) {
      console.error('Razorpay order creation failed:', err.message);
      throw new AppError('Could not start the payment. Please try again', 502);
    }

    // Pehla likhne wala jeetega. Parallel calls mein baaki ke Razorpay orders bekaar rahte hain (unpaid, bina nuksan)
    await Order.updateOne(
      { _id: order._id, status: 'pending_payment', 'payment.razorpayOrderId': { $exists: false } },
      { $set: { 'payment.razorpayOrderId': rzp.id } }
    );
  }

  // Jo DB mein saved hai wahi sabko do, taaki sab ek hi Razorpay order use karein
  const fresh = await Order.findOne({ _id: order._id, user: userId });
  assertPayable(fresh);

  return {
    orderId: fresh.id,
    razorpayOrderId: fresh.payment.razorpayOrderId,
    amount: fresh.totalAmount,
    currency: 'INR',
    keyId, // public hai, frontend ko chahiye
  };
}

async function verifyPayment(userId, body) {
  requireGateway();
  const { razorpay_order_id: rzOrderId, razorpay_payment_id: rzPaymentId, razorpay_signature: signature } = body;

  // Sirf is user ka apna order
  const order = await Order.findOne({ user: userId, 'payment.razorpayOrderId': rzOrderId });
  if (!order) throw new AppError('Order not found', 404);

  if (!verifyPaymentSignature({ orderId: rzOrderId, paymentId: rzPaymentId, signature, secret: keySecret })) {
    throw new AppError('Invalid payment signature', 400);
  }

  const { order: updated, outcome } = await markOrderPaid({
    razorpayOrderId: rzOrderId,
    razorpayPaymentId: rzPaymentId,
  });

  if (outcome === 'refunding') {
    throw new AppError('This order was cancelled before your payment arrived. The amount will be refunded', 409);
  }
  if (outcome !== 'paid' && outcome !== 'already_processed') {
    throw new AppError('Could not confirm this payment', 409);
  }
  return updated;
}

async function handleWebhook(rawBody, signature) {
  if (!webhookSecret) throw new AppError('Webhook is not configured', 503);
  if (!verifyWebhookSignature(rawBody, signature, webhookSecret)) {
    throw new AppError('Invalid webhook signature', 400);
  }

  let event;
  try {
    event = JSON.parse(rawBody.toString('utf8'));
  } catch {
    throw new AppError('Invalid JSON', 400);
  }

  const payment = event.payload?.payment?.entity;
  const refund = event.payload?.refund?.entity;

  switch (event.event) {
    case 'payment.captured':
    case 'order.paid':
      if (payment?.order_id && payment?.id) {
        await markOrderPaid({
          razorpayOrderId: payment.order_id,
          razorpayPaymentId: payment.id,
          amount: payment.amount,
        });
      }
      break;

    case 'refund.processed':
      if (refund?.payment_id) {
        await Order.updateOne(
          { 'payment.razorpayPaymentId': refund.payment_id, 'payment.status': { $in: ['refund_pending', 'refund_failed'] } },
          { $set: { 'payment.status': 'refunded', 'payment.refundId': refund.id, 'payment.refundedAt': new Date() } }
        );
      }
      break;

    case 'refund.failed':
      if (refund?.payment_id) {
        await Order.updateOne(
          { 'payment.razorpayPaymentId': refund.payment_id, 'payment.status': 'refund_pending' },
          { $set: { 'payment.status': 'refund_failed' } }
        );
      }
      break;

    default:
      break; // payment.failed, payment.authorized jaise events: kuch karna nahi
  }

  // 2xx = "mil gaya, dobara mat bhejo". Koi anjaani galti hui to error handler 500 dega aur Razorpay retry karega
  return { received: true };
}

module.exports = { createPayment, verifyPayment, handleWebhook, markOrderPaid, runRefund, retryRefund };