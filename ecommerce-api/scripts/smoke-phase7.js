const mongoose = require('mongoose');
const crypto = require('crypto');
const env = require('../src/config/env');
const { DEV_DEFAULTS } = require('../src/config/razorpay');
const orderService = require('../src/services/order.service');
const User = require('../src/models/User');
const Product = require('../src/models/Product');
const Category = require('../src/models/Category');
const Cart = require('../src/models/Cart');
const Order = require('../src/models/Order');

const BASE = `http://localhost:${env.PORT}/api/v1`;
const stamp = Date.now();
const ZERO_ID = '000000000000000000000000';
const N = (s) => `Test ${stamp} ${s}`;
const key = () => crypto.randomUUID();
const rnd = () => crypto.randomBytes(6).toString('hex');
const KEY_SECRET = env.RAZORPAY_KEY_SECRET || DEV_DEFAULTS.keySecret;
const HOOK_SECRET = env.RAZORPAY_WEBHOOK_SECRET || DEV_DEFAULTS.webhookSecret;
const hmac = (secret, data) => crypto.createHmac('sha256', secret).update(data).digest('hex');
const sorted = (arr) => [...arr].sort((a, b) => a - b);

const ADDR = {
  fullName: 'Test Buyer',
  phone: '9876543210',
  line1: '12 MG Road',
  city: 'Pune',
  state: 'Maharashtra',
  postalCode: '411001',
};

let passed = 0;
let failed = 0;

function check(name, condition, extra = '') {
  if (condition) {
    passed++;
    console.log(`✅ ${name}`);
  } else {
    failed++;
    console.log(`❌ ${name} ${extra}`);
  }
}

async function call(method, url, { body, token, headers = {} } = {}) {
  const h = { 'Content-Type': 'application/json', ...headers };
  if (token) h.Authorization = `Bearer ${token}`;
  const res = await fetch(BASE + url, { method, headers: h, body: body ? JSON.stringify(body) : undefined });
  const text = await res.text();
  let data = text;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {}
  return { status: res.status, data };
}

async function webhook(payload, { sign = true, signature, raw } = {}) {
  const text = raw ?? JSON.stringify(payload);
  const headers = { 'Content-Type': 'application/json' };
  if (sign) headers['X-Razorpay-Signature'] = signature ?? hmac(HOOK_SECRET, text);
  const res = await fetch(`${BASE}/payments/webhook`, { method: 'POST', headers, body: text });
  const t = await res.text();
  let data = t;
  try {
    data = t ? JSON.parse(t) : null;
  } catch {}
  return { status: res.status, data };
}

const capturedEvent = (rzOrderId, paymentId, amount) => ({
  entity: 'event',
  event: 'payment.captured',
  payload: { payment: { entity: { id: paymentId, order_id: rzOrderId, amount, currency: 'INR', status: 'captured' } } },
});

const refundEvent = (type, paymentId, refundId = 'rfnd_test1') => ({
  entity: 'event',
  event: type,
  payload: { refund: { entity: { id: refundId, payment_id: paymentId, status: type === 'refund.processed' ? 'processed' : 'failed' } } },
});

const goodBody = (rz, pid) => ({
  razorpay_order_id: rz,
  razorpay_payment_id: pid,
  razorpay_signature: hmac(KEY_SECRET, `${rz}|${pid}`),
});

async function run() {
  let r;
  const pass = 'Password123';

  async function mkUser(tag) {
    const email = `test_${tag}_${stamp}@example.com`;
    const res = await call('POST', '/auth/signup', { body: { name: `User ${tag}`, email, password: pass } });
    return { token: res.data?.token, id: res.data?.user?.id, email };
  }

  const A = await mkUser('a');
  const B = await mkUser('b');
  const ADMIN = await mkUser('admin');
  await User.updateOne({ email: ADMIN.email }, { role: 'admin' });
  check('Test users ready', [A, B, ADMIN].every((u) => u.token && u.id));

  r = await call('POST', '/categories', { token: ADMIN.token, body: { name: N('Pay') } });
  const category = r.data;
  r = await call('POST', '/products', {
    token: ADMIN.token,
    body: { name: N('P1'), price: 1000, stock: 100, category: category.id },
  });
  const P1 = r.data;
  check('Test product ready', !!P1?.id, `got ${r.status}`);

  const stockOf = async () => (await Product.findById(P1.id).select('stock')).stock;
  const dbOrder = (o) => Order.findById(o.id);

  async function mkOrder(user, qty = 1) {
    await call('DELETE', '/cart', { token: user.token });
    await call('POST', '/cart/items', { token: user.token, body: { productId: P1.id, quantity: qty } });
    const res = await call('POST', '/orders', {
      token: user.token,
      headers: { 'Idempotency-Key': key() },
      body: { shippingAddress: ADDR },
    });
    return res.data;
  }

  const startPay = (user, order) =>
    call('POST', '/payments/create', { token: user.token, body: { orderId: order.id } });
  const verify = (user, body) => call('POST', '/payments/verify', { token: user.token, body });
  const cancel = (user, order) => call('POST', `/orders/${order.id}/cancel`, { token: user.token });

  async function payViaWebhook(user, order, paymentId = `pay_${rnd()}`) {
    const s = await startPay(user, order);
    await webhook(capturedEvent(s.data.razorpayOrderId, paymentId, order.totalAmount));
    return { rz: s.data.razorpayOrderId, paymentId };
  }

  // ---------- Access control ----------
  r = await call('POST', '/payments/create', { body: { orderId: ZERO_ID } });
  check('Create payment without token (401)', r.status === 401, `got ${r.status}`);
  r = await call('POST', '/payments/verify', { body: {} });
  check('Verify without token (401)', r.status === 401, `got ${r.status}`);
  r = await call('POST', `/admin/orders/${ZERO_ID}/refund/retry`);
  check('Refund retry without token (401)', r.status === 401, `got ${r.status}`);
  r = await call('POST', `/admin/orders/${ZERO_ID}/refund/retry`, { token: A.token });
  check('Refund retry as normal user (403)', r.status === 403, `got ${r.status}`);

  // ---------- Webhook signature ----------
  r = await webhook({ event: 'x' }, { sign: false });
  check('Webhook without signature (400)', r.status === 400, `got ${r.status}`);
  r = await webhook({ event: 'x' }, { signature: 'a'.repeat(64) });
  check('Webhook with a wrong signature (400)', r.status === 400, `got ${r.status}`);
  r = await webhook(null, { raw: 'this is not json' });
  check('Webhook with a valid signature but invalid JSON (400)', r.status === 400, `got ${r.status}`);

  // ---------- Create payment ----------
  const o1 = await mkOrder(A, 1);
  check('New order is unpaid and expires in about ORDER_EXPIRY_MINUTES', o1?.payment?.status === 'unpaid' && Math.abs(new Date(o1.expiresAt).getTime() - Date.now() - env.ORDER_EXPIRY_MINUTES * 60000) < 60000);

  r = await call('POST', '/payments/create', { token: A.token, body: { orderId: o1.id, amount: 1, currency: 'USD' } });
  check(
    'Create payment: razorpay order id, key id and the SERVER amount (client amount ignored) (200)',
    r.status === 200 && /^order_/.test(r.data?.razorpayOrderId || '') && r.data.amount === o1.totalAmount && r.data.currency === 'INR' && !!r.data.keyId,
    `got ${r.status} ${JSON.stringify(r.data)}`
  );

  if (!/^order_mock_/.test(r.data?.razorpayOrderId || '')) {
    failed++;
    console.log('❌ The server is not running in mock mode. Stop it and start it with: npm run dev:mock');
    return;
  }
  const rz1 = r.data.razorpayOrderId;

  r = await startPay(A, o1);
  check('Creating again returns the same razorpay order', r.status === 200 && r.data?.razorpayOrderId === rz1, `got ${r.data?.razorpayOrderId}`);

  const o2 = await mkOrder(A, 1);
  const par = await Promise.all([1, 2, 3].map(() => startPay(A, o2)));
  check('3 parallel creates: all 200 and all return the same razorpay order', par.every((x) => x.status === 200) && new Set(par.map((x) => x.data?.razorpayOrderId)).size === 1, `got ${par.map((x) => x.status)}`);
  check('That id is the one stored in the DB', (await dbOrder(o2)).payment.razorpayOrderId === par[0].data?.razorpayOrderId);

  r = await startPay(B, o1);
  check("B cannot pay A's order (404)", r.status === 404, `got ${r.status}`);
  r = await call('POST', '/payments/create', { token: A.token, body: { orderId: 'abc' } });
  check('Invalid order id (400)', r.status === 400, `got ${r.status}`);
  r = await call('POST', '/payments/create', { token: A.token, body: { orderId: ZERO_ID } });
  check('Unknown order id (404)', r.status === 404, `got ${r.status}`);
  r = await call('POST', '/payments/create', { token: A.token, body: {} });
  check('Missing orderId (400)', r.status === 400, `got ${r.status}`);

  // ---------- Verify ----------
  const pid1 = `pay_${rnd()}`;

  r = await verify(A, { ...goodBody(rz1, pid1), razorpay_signature: 'a'.repeat(64) });
  check('Wrong signature (400)', r.status === 400, `got ${r.status}`);
  r = await verify(A, { ...goodBody(rz1, pid1), razorpay_payment_id: `pay_${rnd()}` });
  check('Signature belonging to another payment id (400)', r.status === 400, `got ${r.status}`);
  r = await verify(A, { ...goodBody(rz1, pid1), razorpay_signature: hmac('some-wrong-secret', `${rz1}|${pid1}`) });
  check('Signature made with a wrong secret (400)', r.status === 400, `got ${r.status}`);
  r = await verify(A, { razorpay_order_id: rz1 });
  check('Missing fields (400)', r.status === 400, `got ${r.status}`);
  r = await verify(A, { ...goodBody(rz1, pid1), razorpay_signature: 'short' });
  check('Malformed signature (400)', r.status === 400, `got ${r.status}`);
  check('Bad attempts left the order unpaid', (await dbOrder(o1)).status === 'pending_payment');

  r = await verify(B, goodBody(rz1, pid1));
  check("B cannot confirm A's payment even with a valid signature (404)", r.status === 404, `got ${r.status}`);
  r = await verify(A, goodBody('order_doesnotexist123', pid1));
  check('Unknown razorpay order (404)', r.status === 404, `got ${r.status}`);

  r = await verify(A, goodBody(rz1, pid1));
  check(
    'Valid signature marks the order paid (200)',
    r.status === 200 && r.data?.status === 'paid' && r.data.payment.status === 'paid' && r.data.payment.razorpayPaymentId === pid1 && !!r.data.payment.paidAt,
    `got ${r.status} ${JSON.stringify(r.data)}`
  );
  check('History: pending_payment, then paid by the system', JSON.stringify(r.data?.statusHistory?.map((h) => h.status)) === JSON.stringify(['pending_payment', 'paid']) && r.data.statusHistory[1].by === null);

  r = await verify(A, goodBody(rz1, pid1));
  check('Verifying again is idempotent (200, still one "paid" entry)', r.status === 200 && r.data?.statusHistory?.length === 2, `got ${r.status}`);

  r = await startPay(A, o1);
  check('Cannot start a payment for a paid order (409)', r.status === 409, `got ${r.status}`);

  // ---------- Cancel paid order = refund ----------
  const sb1 = await stockOf();
  r = await cancel(A, o1);
  check('Customer cancels a paid order (200)', r.status === 200 && r.data?.status === 'cancelled', `got ${r.status}`);
  check('Refund is processed (status refunded, refundId, refundedAt)', r.data?.payment?.status === 'refunded' && /^rfnd_mock_/.test(r.data.payment.refundId || '') && !!r.data.payment.refundedAt, `got ${JSON.stringify(r.data?.payment)}`);
  check('Stock restored on cancel', (await stockOf()) === sb1 + 1);

  // ---------- Parallel cancel of a paid order ----------
  const o3 = await mkOrder(A, 2);
  await payViaWebhook(A, o3);
  const sb3 = await stockOf();
  const cancels = await Promise.all([1, 2, 3].map(() => cancel(A, o3)));
  check('3 parallel cancels of a paid order: one 200, two 409', JSON.stringify(sorted(cancels.map((c) => c.status))) === JSON.stringify([200, 409, 409]), `got ${cancels.map((c) => c.status)}`);
  const d3 = await dbOrder(o3);
  check('Refunded exactly once and stock restored exactly once (+2)', d3.payment.status === 'refunded' && (await stockOf()) === sb3 + 2, `got ${d3.payment.status} stock ${await stockOf()} vs ${sb3}`);

  // ---------- Webhook behaviour ----------
  const o4 = await mkOrder(A, 1);
  const rz4 = (await startPay(A, o4)).data.razorpayOrderId;
  const pid4 = `pay_${rnd()}`;

  r = await webhook(capturedEvent(rz4, `pay_${rnd()}`, 1));
  check('Webhook with a wrong amount: acknowledged (200) but ignored', r.status === 200 && (await dbOrder(o4)).status === 'pending_payment', `got ${r.status}`);
  r = await webhook(capturedEvent('order_unknown999', `pay_${rnd()}`, 100));
  check('Webhook for an unknown razorpay order is acknowledged (200)', r.status === 200, `got ${r.status}`);
  r = await webhook({ event: 'payment.failed', payload: { payment: { entity: { id: `pay_${rnd()}`, order_id: rz4, amount: o4.totalAmount } } } });
  check('payment.failed: 200 and nothing changes', r.status === 200 && (await dbOrder(o4)).status === 'pending_payment', `got ${r.status}`);
  r = await webhook({ event: 'something.else', payload: {} });
  check('Unknown event types are acknowledged (200)', r.status === 200, `got ${r.status}`);

  const good = capturedEvent(rz4, pid4, o4.totalAmount);
  const goodText = JSON.stringify(good);
  r = await webhook(null, { raw: goodText.replace(pid4, 'pay_attacker1234'), signature: hmac(HOOK_SECRET, goodText) });
  check('Body changed after signing (400) and the order stays unpaid', r.status === 400 && (await dbOrder(o4)).status === 'pending_payment', `got ${r.status}`);

  r = await webhook(good);
  const d4 = await dbOrder(o4);
  check('payment.captured webhook marks the order paid (200)', r.status === 200 && d4.status === 'paid' && d4.payment.razorpayPaymentId === pid4 && d4.payment.status === 'paid', `got ${r.status} ${d4.status}`);
  r = await webhook(good);
  check('Same event delivered again: 200, nothing duplicated', r.status === 200 && (await dbOrder(o4)).statusHistory.filter((h) => h.status === 'paid').length === 1);

  // ---------- verify + webhook at the same time ----------
  const o5 = await mkOrder(A, 1);
  const rz5 = (await startPay(A, o5)).data.razorpayOrderId;
  const pid5 = `pay_${rnd()}`;
  const [v5, w5] = await Promise.all([verify(A, goodBody(rz5, pid5)), webhook(capturedEvent(rz5, pid5, o5.totalAmount))]);
  check('verify and webhook arriving together: both succeed', v5.status === 200 && w5.status === 200, `got ${v5.status}/${w5.status}`);
  const d5 = await dbOrder(o5);
  check('Order is paid with exactly one "paid" entry', d5.status === 'paid' && d5.statusHistory.filter((h) => h.status === 'paid').length === 1);

  // ---------- Expiry ----------
  const past = new Date(Date.now() - 60 * 1000);
  const o6 = await mkOrder(B, 1);
  const sb6 = await stockOf();
  await Order.updateOne({ _id: o6.id }, { $set: { expiresAt: past } });

  r = await startPay(B, o6);
  check('An expired order cannot be paid (409)', r.status === 409 && /expired/i.test(r.data?.error || ''), `got ${r.status}`);

  await orderService.expireStaleOrders(500);
  const d6 = await dbOrder(o6);
  check('Expiry job cancels the unpaid order (history actor is the system)', d6.status === 'cancelled' && d6.statusHistory.at(-1).by === null);
  check('Expiry job restored the stock', (await stockOf()) === sb6 + 1);

  const o7 = await mkOrder(B, 1);
  await payViaWebhook(B, o7);
  await Order.updateOne({ _id: o7.id }, { $set: { expiresAt: past } });
  await orderService.expireStaleOrders(500);
  check('Expiry never touches a paid order', (await dbOrder(o7)).status === 'paid');

  // ---------- Late payment (cancel ho chuke order par paisa aaya) ----------
  const o8 = await mkOrder(B, 1);
  const rz8 = (await startPay(B, o8)).data.razorpayOrderId;
  await cancel(B, o8);
  const sb8 = await stockOf();
  const pid8 = `pay_${rnd()}`;

  r = await webhook(capturedEvent(rz8, pid8, o8.totalAmount));
  const d8 = await dbOrder(o8);
  check('Payment arriving after cancel is refunded automatically', r.status === 200 && d8.status === 'cancelled' && d8.payment.status === 'refunded' && d8.payment.razorpayPaymentId === pid8 && /^rfnd_mock_/.test(d8.payment.refundId || ''), `got ${r.status} ${JSON.stringify(d8.payment)}`);
  check('Late payment does not touch the stock again', (await stockOf()) === sb8);
  r = await webhook(capturedEvent(rz8, pid8, o8.totalAmount));
  check('Same late-payment event again: still a single refund', r.status === 200 && (await dbOrder(o8)).payment.refundId === d8.payment.refundId);

  const o9 = await mkOrder(B, 1);
  const rz9 = (await startPay(B, o9)).data.razorpayOrderId;
  await cancel(B, o9);
  r = await verify(B, goodBody(rz9, `pay_${rnd()}`));
  check('verify on a cancelled order: 409 and the money is refunded', r.status === 409 && /refund/i.test(r.data?.error || '') && (await dbOrder(o9)).payment.status === 'refunded', `got ${r.status} ${r.data?.error}`);

  // ---------- Refund failure + admin retry ----------
  const o10 = await mkOrder(A, 1);
  const failPid = `pay_refundfail_${rnd()}`;
  await payViaWebhook(A, o10, failPid);
  const sb10 = await stockOf();

  r = await cancel(A, o10);
  check('Cancel still succeeds when the gateway refund fails (200, refund_failed)', r.status === 200 && r.data?.status === 'cancelled' && r.data.payment.status === 'refund_failed', `got ${r.status} ${JSON.stringify(r.data?.payment)}`);
  check('Stock is restored even though the refund failed', (await stockOf()) === sb10 + 1);

  r = await call('POST', `/admin/orders/${o10.id}/refund/retry`, { token: ADMIN.token });
  check('Retry while the gateway still fails keeps refund_failed (200)', r.status === 200 && r.data?.payment?.status === 'refund_failed', `got ${r.status}`);

  await Order.updateOne({ _id: o10.id }, { $set: { 'payment.razorpayPaymentId': `pay_${rnd()}` } });
  r = await call('POST', `/admin/orders/${o10.id}/refund/retry`, { token: ADMIN.token });
  check('Retry after the problem is fixed: refunded', r.status === 200 && r.data?.payment?.status === 'refunded' && /^rfnd_mock_/.test(r.data.payment.refundId || ''), `got ${r.status} ${JSON.stringify(r.data?.payment)}`);

  r = await call('POST', `/admin/orders/${o10.id}/refund/retry`, { token: ADMIN.token });
  check('Retry when nothing failed (409)', r.status === 409, `got ${r.status}`);
  r = await call('POST', `/admin/orders/${ZERO_ID}/refund/retry`, { token: ADMIN.token });
  check('Retry for an unknown order (404)', r.status === 404, `got ${r.status}`);
  r = await call('POST', '/admin/orders/abc/refund/retry', { token: ADMIN.token });
  check('Retry with an invalid id (400)', r.status === 400, `got ${r.status}`);

  // ---------- Refund webhooks ----------
  const o11 = await mkOrder(A, 1);
  const pid11 = `pay_${rnd()}`;
  await payViaWebhook(A, o11, pid11);
  await Order.updateOne({ _id: o11.id }, { $set: { status: 'cancelled', 'payment.status': 'refund_pending' } });

  r = await webhook(refundEvent('refund.failed', pid11));
  check('refund.failed webhook: refund_failed', r.status === 200 && (await dbOrder(o11)).payment.status === 'refund_failed', `got ${r.status}`);
  r = await webhook(refundEvent('refund.processed', pid11, 'rfnd_real1'));
  const d11 = await dbOrder(o11);
  check('refund.processed webhook: refunded with refund id and time', r.status === 200 && d11.payment.status === 'refunded' && d11.payment.refundId === 'rfnd_real1' && !!d11.payment.refundedAt, `got ${r.status} ${JSON.stringify(d11.payment)}`);

  // ---------- Other cancel paths ----------
  const o12 = await mkOrder(A, 1);
  await payViaWebhook(A, o12);
  r = await call('PATCH', `/admin/orders/${o12.id}/status`, { token: ADMIN.token, body: { status: 'cancelled' } });
  check('Admin cancels a paid order: refunded', r.status === 200 && r.data?.status === 'cancelled' && r.data.payment.status === 'refunded', `got ${r.status}`);

  const o13 = await mkOrder(A, 1);
  r = await cancel(A, o13);
  check('Cancelling an unpaid order triggers no refund', r.status === 200 && r.data?.payment?.status === 'unpaid' && !r.data.payment.refundId, `got ${JSON.stringify(r.data?.payment)}`);

  const o14 = await mkOrder(A, 1);
  await payViaWebhook(A, o14);
  r = await call('PATCH', `/admin/orders/${o14.id}/status`, { token: ADMIN.token, body: { status: 'shipped' } });
  check('Admin ships a paid order (200)', r.status === 200 && r.data?.status === 'shipped', `got ${r.status}`);
  r = await cancel(A, o14);
  check('A shipped order cannot be cancelled (409) and stays paid', r.status === 409 && (await dbOrder(o14)).payment.status === 'paid', `got ${r.status}`);
}

async function main() {
  await mongoose.connect(env.MONGO_URI);
  try {
    await run();
  } catch (err) {
    failed++;
    console.error(`\nTest run crashed: ${err.message}`);
    console.error('Is the server running in mock mode (npm run dev:mock)?');
  } finally {
    const re = new RegExp(`^Test ${stamp} `);
    const users = await User.find({ email: new RegExp(`^test_(a|b|admin)_${stamp}@`) }).select('_id');
    const ids = users.map((u) => u._id);
    const o = await Order.deleteMany({ user: { $in: ids } });
    const cr = await Cart.deleteMany({ user: { $in: ids } });
    const p = await Product.deleteMany({ name: re });
    const c = await Category.deleteMany({ name: re });
    const u = await User.deleteMany({ _id: { $in: ids } });
    console.log(
      `\n(cleanup: ${o.deletedCount} orders, ${cr.deletedCount} carts, ${p.deletedCount} products, ${c.deletedCount} categories, ${u.deletedCount} users deleted)`
    );
    await mongoose.connection.close();
  }
  console.log(`Result: ${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}

main();