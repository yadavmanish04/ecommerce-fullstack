const mongoose = require('mongoose');
const crypto = require('crypto');
const env = require('../src/config/env');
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

  const res = await fetch(BASE + url, {
    method,
    headers: h,
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data = text;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {}
  return { status: res.status, data, replayed: res.headers.get('idempotent-replayed') === 'true' };
}

function place(user, opts = {}) {
  const k = 'k' in opts ? opts.k : key();
  const address = 'address' in opts ? opts.address : ADDR;
  return call('POST', '/orders', {
    token: user.token,
    headers: k === null ? {} : { 'Idempotency-Key': k },
    body: { ...(address === undefined ? {} : { shippingAddress: address }), ...(opts.extra || {}) },
  });
}

const sorted = (arr) => [...arr].sort((a, b) => a - b);
const stockOf = async (p) => (await Product.findById(p.id).select('stock')).stock;
const itemOf = (order, productId) => order?.items?.find((i) => i.product === productId);

async function run() {
  let r;
  const pass = 'Password123';

  async function mkUser(tag) {
    const email = `test_${tag}_${stamp}@example.com`;
    const res = await call('POST', '/auth/signup', {
      body: { name: `User ${tag}`, email, password: pass },
    });
    return { token: res.data?.token, id: res.data?.user?.id, email };
  }

  const addToCart = (user, p, quantity = 1) =>
    call('POST', '/cart/items', { token: user.token, body: { productId: p.id, quantity } });
  const getCart = (user) => call('GET', '/cart', { token: user.token });
  const adminStatus = (orderId, status) =>
    call('PATCH', `/admin/orders/${orderId}/status`, { token: ADMIN.token, body: { status } });
  const userCancel = (user, orderId) =>
    call('POST', `/orders/${orderId}/cancel`, { token: user.token });
  const markPaid = (orderId) => Order.updateOne({ _id: orderId }, { $set: { status: 'paid' } });

  // ---------- Setup ----------
  const A = await mkUser('a');
  const B = await mkUser('b');
  const ADMIN = await mkUser('admin');
  const C = [];
  for (let i = 1; i <= 5; i++) C.push(await mkUser(`c${i}`));
  await User.updateOne({ email: ADMIN.email }, { role: 'admin' });
  check('Test users ready', [A, B, ADMIN, ...C].every((u) => u.token && u.id));

  r = await call('POST', '/categories', { token: ADMIN.token, body: { name: N('Orders') } });
  const category = r.data;

  const mkProduct = async (label, price, stock) =>
    (await call('POST', '/products', {
      token: ADMIN.token,
      body: { name: N(label), price, stock, category: category.id },
    })).data;

  const P1 = await mkProduct('P1', 1000, 10);
  const P2 = await mkProduct('P2', 2500, 5);
  const P3 = await mkProduct('P3', 49900, 5);   // free shipping ki seema par
  const P3b = await mkProduct('P3b', 49899, 5); // seema se ek paisa kam
  const PU = await mkProduct('PU', 200, 5);
  const PL = await mkProduct('PL', 800, 1);     // sirf 1 unit
  const PR = await mkProduct('PR', 300, 2);     // overselling test
  check('Test products ready', [P1, P2, P3, P3b, PU, PL, PR].every((p) => p?.id));

  // ---------- Access control ----------
  r = await call('POST', '/orders', { headers: { 'Idempotency-Key': key() }, body: { shippingAddress: ADDR } });
  check('Create order without token (401)', r.status === 401, `got ${r.status}`);
  r = await call('GET', '/orders');
  check('List orders without token (401)', r.status === 401, `got ${r.status}`);
  r = await call('GET', `/orders/${ZERO_ID}`);
  check('Get order without token (401)', r.status === 401, `got ${r.status}`);
  r = await call('POST', `/orders/${ZERO_ID}/cancel`);
  check('Cancel without token (401)', r.status === 401, `got ${r.status}`);
  r = await call('GET', '/admin/orders');
  check('Admin list without token (401)', r.status === 401, `got ${r.status}`);
  r = await call('GET', '/admin/orders', { token: A.token });
  check('Admin list as normal user (403)', r.status === 403, `got ${r.status}`);
  r = await call('PATCH', `/admin/orders/${ZERO_ID}/status`, { token: A.token, body: { status: 'shipped' } });
  check('Admin status change as normal user (403)', r.status === 403, `got ${r.status}`);

  // ---------- Validation ----------
  r = await place(A, { k: null });
  check('Missing Idempotency-Key header (400)', r.status === 400 && /Idempotency-Key/.test(r.data?.error || ''), `got ${r.status}`);
  r = await place(A, { k: 'short' });
  check('Too short Idempotency-Key (400)', r.status === 400, `got ${r.status}`);
  r = await place(A);
  check('Empty cart (400)', r.status === 400 && /empty/i.test(r.data?.error || ''), `got ${r.status} ${r.data?.error}`);

  await addToCart(A, P1, 2);
  await addToCart(A, P2, 1);

  r = await place(A, { address: undefined });
  check('Missing shippingAddress (400)', r.status === 400, `got ${r.status}`);
  r = await place(A, { address: { ...ADDR, phone: '12345' } });
  check('Invalid phone (400, field-wise error)', r.status === 400 && r.data?.details?.some((d) => d.field === 'shippingAddress.phone'), `got ${r.status}`);
  r = await place(A, { address: { ...ADDR, postalCode: '012345' } });
  check('Invalid PIN code (400)', r.status === 400, `got ${r.status}`);

  r = await getCart(A);
  check('Failed validations left stock and cart untouched', (await stockOf(P1)) === 10 && r.data?.items?.length === 2);

  // ---------- Happy path ----------
  const kA = key();
  r = await place(A, {
    k: kA,
    extra: {
      totalAmount: 1,
      subtotal: 1,
      shippingFee: 0,
      status: 'paid',
      user: B.id,
      items: [{ product: P1.id, price: 1, quantity: 99 }],
    },
  });
  check('Order created (201)', r.status === 201, `got ${r.status} ${JSON.stringify(r.data)}`);
  const o1 = r.data;
  check('Client-sent status, user, items and totals are ignored', o1?.status === 'pending_payment' && o1?.user === A.id && o1?.items?.length === 2);
  check('Totals computed by the server: subtotal 4500, shipping 4900, total 9400', o1?.subtotal === 4500 && o1?.shippingFee === 4900 && o1?.totalAmount === 9400, `got ${o1?.subtotal}/${o1?.shippingFee}/${o1?.totalAmount}`);
  check(
    'Items are a snapshot (name, unit price, quantity, line total)',
    itemOf(o1, P1.id)?.name === N('P1') && itemOf(o1, P1.id)?.price === 1000 && itemOf(o1, P1.id)?.quantity === 2 && itemOf(o1, P1.id)?.lineTotal === 2000
  );
  check('History starts with pending_payment; idempotencyKey is hidden', o1?.statusHistory?.length === 1 && o1.statusHistory[0].status === 'pending_payment' && !('idempotencyKey' in o1));

  check('Stock reduced (P1 10 to 8, P2 5 to 4)', (await stockOf(P1)) === 8 && (await stockOf(P2)) === 4);
  r = await getCart(A);
  check('Cart is emptied after the order', r.data?.items?.length === 0);

  // ---------- Idempotency ----------
  r = await place(A, { k: kA });
  check('Same key again returns the same order (200, replayed header)', r.status === 200 && r.replayed === true && r.data?.id === o1.id, `got ${r.status}`);
  check('Replay created no second order and reduced no stock', (await Order.countDocuments({ user: A.id })) === 1 && (await stockOf(P1)) === 8);

  await addToCart(B, PU, 1);
  r = await place(B, { k: kA });
  check("Idempotency keys are per user (B can reuse A's key) (201)", r.status === 201 && r.data?.id !== o1.id, `got ${r.status}`);

  // ---------- Isolation ----------
  r = await call('GET', `/orders/${o1.id}`, { token: B.token });
  check("B cannot read A's order (404)", r.status === 404, `got ${r.status}`);
  r = await userCancel(B, o1.id);
  check("B cannot cancel A's order (404)", r.status === 404, `got ${r.status}`);
  check("A's order is untouched", (await Order.findById(o1.id)).status === 'pending_payment');
  r = await call('GET', '/orders', { token: B.token });
  check("B's list holds only B's orders", r.status === 200 && r.data.pagination.total === 1 && r.data.items.every((o) => o.user === B.id));
  r = await call('GET', `/orders/${o1.id}`, { token: A.token });
  check('A can read own order (200)', r.status === 200 && r.data?.id === o1.id, `got ${r.status}`);
  r = await call('GET', '/orders/abc', { token: A.token });
  check('Invalid order id (400)', r.status === 400, `got ${r.status}`);
  r = await call('GET', `/orders/${ZERO_ID}`, { token: A.token });
  check('Unknown order id (404)', r.status === 404, `got ${r.status}`);

  // ---------- Snapshot ----------
  r = await call('PUT', `/products/${P1.id}`, { token: ADMIN.token, body: { price: 5000, name: N('P1 renamed') } });
  check('Admin changes P1 price and name (200)', r.status === 200, `got ${r.status}`);
  r = await call('GET', `/orders/${o1.id}`, { token: A.token });
  check(
    'Old order keeps the old price and name (snapshot)',
    itemOf(r.data, P1.id)?.price === 1000 && itemOf(r.data, P1.id)?.name === N('P1') && r.data.totalAmount === 9400
  );

  // ---------- Cancel + stock restore ----------
  r = await userCancel(A, o1.id);
  check('Customer cancels pending order (200)', r.status === 200 && r.data?.status === 'cancelled', `got ${r.status}`);
  check('History records the cancel', r.data?.statusHistory?.length === 2 && r.data.statusHistory[1].status === 'cancelled' && r.data.statusHistory[1].by === A.id);
  check('Stock restored on cancel (P1 back to 10, P2 back to 5)', (await stockOf(P1)) === 10 && (await stockOf(P2)) === 5);

  r = await userCancel(A, o1.id);
  check('Cancelling twice (409)', r.status === 409, `got ${r.status}`);
  check('Second cancel did not restore stock again', (await stockOf(P1)) === 10 && (await stockOf(P2)) === 5);

  // ---------- Parallel cancel ----------
  await addToCart(A, P1, 1);
  r = await place(A);
  const o2 = r.data;
  check('Second order (201), P1 stock 9', r.status === 201 && (await stockOf(P1)) === 9, `got ${r.status}`);

  const cancels = await Promise.all([1, 2, 3].map(() => userCancel(A, o2.id)));
  check('3 parallel cancels: exactly one wins (200), two get 409', JSON.stringify(sorted(cancels.map((c) => c.status))) === JSON.stringify([200, 409, 409]), `got ${cancels.map((c) => c.status)}`);
  check('Stock restored exactly once (P1 = 10, not 11 or 12)', (await stockOf(P1)) === 10, `got ${await stockOf(P1)}`);

  // ---------- Status flow ----------
  await addToCart(A, P1, 1);
  r = await place(A);
  const o3 = r.data;
  check('Third order (201), P1 stock 9', r.status === 201 && (await stockOf(P1)) === 9);

  r = await adminStatus(o3.id, 'shipped');
  check('Cannot ship an unpaid order (409)', r.status === 409, `got ${r.status}`);
  r = await adminStatus(o3.id, 'paid');
  check('Admin cannot set "paid" through the API (400)', r.status === 400, `got ${r.status}`);
  r = await adminStatus(o3.id, 'bogus');
  check('Unknown status (400)', r.status === 400, `got ${r.status}`);
  r = await call('PATCH', `/admin/orders/${o3.id}/status`, { token: ADMIN.token, body: {} });
  check('Missing status (400)', r.status === 400, `got ${r.status}`);

  await markPaid(o3.id); // Phase 7 se pehle: payment ko DB se simulate karte hain
  r = await adminStatus(o3.id, 'shipped');
  check('Admin ships a paid order (200)', r.status === 200 && r.data?.status === 'shipped', `got ${r.status}`);

  r = await userCancel(A, o3.id);
  check('Customer cannot cancel a shipped order (409)', r.status === 409, `got ${r.status}`);
  r = await adminStatus(o3.id, 'cancelled');
  check('Admin cannot cancel a shipped order (409)', r.status === 409, `got ${r.status}`);

  r = await adminStatus(o3.id, 'delivered');
  check('Admin marks delivered (200)', r.status === 200 && r.data?.status === 'delivered', `got ${r.status}`);
  r = await adminStatus(o3.id, 'delivered');
  check('Delivered again (409)', r.status === 409, `got ${r.status}`);
  r = await adminStatus(o3.id, 'shipped');
  check('Delivered to shipped (409)', r.status === 409, `got ${r.status}`);
  r = await userCancel(A, o3.id);
  check('Cancel a delivered order (409)', r.status === 409, `got ${r.status}`);

  r = await call('GET', `/orders/${o3.id}`, { token: A.token });
  check('History shows the path taken', JSON.stringify(r.data?.statusHistory?.map((h) => h.status)) === JSON.stringify(['pending_payment', 'shipped', 'delivered']), `got ${JSON.stringify(r.data?.statusHistory?.map((h) => h.status))}`);
  check('Stock not restored for a delivered order (P1 still 9)', (await stockOf(P1)) === 9);

  // Paid order cancel
  await addToCart(A, P1, 1);
  r = await place(A);
  const o4 = r.data;
  await markPaid(o4.id);
  check('Fourth order, P1 stock 8', (await stockOf(P1)) === 8);
  r = await userCancel(A, o4.id);
  check('Customer can cancel a paid order (200)', r.status === 200 && r.data?.status === 'cancelled', `got ${r.status}`);
  check('Stock restored for the paid order (P1 back to 9)', (await stockOf(P1)) === 9);

  // Admin cancel
  await addToCart(A, P1, 1);
  r = await place(A);
  const o7 = r.data;
  r = await adminStatus(o7.id, 'cancelled');
  check('Admin cancels a pending order (200)', r.status === 200 && r.data?.status === 'cancelled', `got ${r.status}`);
  check('Stock restored on admin cancel (P1 = 9)', (await stockOf(P1)) === 9);

  // ---------- Shipping tiers ----------
  await addToCart(A, P3, 1);
  r = await place(A);
  check('Subtotal exactly 49900 ships free', r.status === 201 && r.data?.shippingFee === 0 && r.data?.totalAmount === 49900, `got ${r.data?.shippingFee}/${r.data?.totalAmount}`);

  await addToCart(A, P3b, 1);
  r = await place(A);
  check('Subtotal 49899 pays shipping (total 54799)', r.status === 201 && r.data?.shippingFee === 4900 && r.data?.totalAmount === 54799, `got ${r.data?.shippingFee}/${r.data?.totalAmount}`);

  // ---------- Checkout problems ----------
  await addToCart(A, P2, 2);
  await addToCart(A, PU, 1);
  await call('PUT', `/products/${P2.id}`, { token: ADMIN.token, body: { stock: 1 } });
  await call('DELETE', `/products/${PU.id}`, { token: ADMIN.token });
  const ordersBefore = await Order.countDocuments({ user: A.id });

  r = await place(A);
  const issues = (r.data?.details || []).map((d) => d.issue).sort();
  check(
    'Checkout with problem items (409) lists every problem',
    r.status === 409 && JSON.stringify(issues) === JSON.stringify(['insufficient_stock', 'unavailable']),
    `got ${r.status} ${JSON.stringify(r.data)}`
  );
  r = await getCart(A);
  check('Failed checkout: no order, stock unchanged, cart kept', (await Order.countDocuments({ user: A.id })) === ordersBefore && (await stockOf(P2)) === 1 && r.data?.items?.length === 2);
  await call('DELETE', '/cart', { token: A.token });

  // ---------- Atomicity: aakhri unit ke liye do log ----------
  for (const u of [C[0], C[1]]) {
    await addToCart(u, P1, 1);
    await addToCart(u, PL, 1); // PL ka sirf 1 unit
  }
  const p1Before = await stockOf(P1);
  const race = await Promise.all([place(C[0]), place(C[1])]);
  check('Two buyers, one last unit: exactly one wins', JSON.stringify(sorted(race.map((x) => x.status))) === JSON.stringify([201, 409]), `got ${race.map((x) => x.status)}`);
  check('Last unit sold exactly once', (await stockOf(PL)) === 0 && (await Order.countDocuments({ 'items.product': PL.id })) === 1);
  check("Loser's other item was rolled back: P1 reduced by exactly 1", (await stockOf(P1)) === p1Before - 1, `before ${p1Before}, now ${await stockOf(P1)}`);
  const loser = race[0].status === 409 ? C[0] : C[1];
  r = await getCart(loser);
  check("Loser's cart is intact", r.data?.items?.length === 2);

  // ---------- Overselling: stock 2, paanch log ----------
  for (const u of C) {
    await call('DELETE', '/cart', { token: u.token });
    await addToCart(u, PR, 1);
  }
  const stress = await Promise.all(C.map((u) => place(u)));
  const wins = stress.filter((x) => x.status === 201).length;
  const losses = stress.filter((x) => x.status === 409).length;
  check('5 buyers, stock 2: exactly 2 orders succeed, 3 get 409', wins === 2 && losses === 3, `got ${stress.map((x) => x.status)}`);
  check('Never oversold: stock is 0 (not negative), exactly 2 orders exist', (await stockOf(PR)) === 0 && (await Order.countDocuments({ 'items.product': PR.id })) === 2);

  // ---------- Parallel duplicate (double-click) ----------
  await call('DELETE', '/cart', { token: B.token });
  await addToCart(B, P1, 1);
  const p1Now = await stockOf(P1);
  const dupKey = key();
  const dups = await Promise.all([1, 2, 3].map(() => place(B, { k: dupKey })));
  const dupIds = new Set(dups.map((x) => x.data?.id));
  check('3 parallel requests with one key: one 201, two 200', JSON.stringify(sorted(dups.map((x) => x.status))) === JSON.stringify([200, 200, 201]), `got ${dups.map((x) => x.status)}`);
  check('All three return the same order', dupIds.size === 1 && !dupIds.has(undefined));
  check('Only one order and one stock decrement', (await Order.countDocuments({ user: B.id, 'items.product': P1.id })) === 1 && (await stockOf(P1)) === p1Now - 1);

  // ---------- Listing + pagination ----------
  const total = await Order.countDocuments({ user: A.id });
  r = await call('GET', '/orders?limit=2&page=1', { token: A.token });
  check('Pagination: page 1 has 2 items with the right total and pages', r.status === 200 && r.data.items.length === 2 && r.data.pagination.total === total && r.data.pagination.totalPages === Math.ceil(total / 2), `got ${JSON.stringify(r.data?.pagination)}`);
  r = await call('GET', `/orders?limit=1&page=1`, { token: A.token });
  const newest = await Order.findOne({ user: A.id }).sort({ createdAt: -1, _id: -1 });
  check('Newest order comes first', r.data?.items?.[0]?.id === String(newest._id));
  r = await call('GET', `/orders?limit=50&page=${Math.ceil(total / 50) + 1}`, { token: A.token });
  check('Page beyond the end is empty (200)', r.status === 200 && r.data.items.length === 0);
  const cancelledCount = await Order.countDocuments({ user: A.id, status: 'cancelled' });
  r = await call('GET', '/orders?status=cancelled&limit=50', { token: A.token });
  check('Filter by status', r.status === 200 && r.data.pagination.total === cancelledCount && r.data.items.every((o) => o.status === 'cancelled'), `got ${r.data?.pagination?.total} vs ${cancelledCount}`);
  r = await call('GET', '/orders?status=bogus', { token: A.token });
  check('Unknown status filter (400)', r.status === 400, `got ${r.status}`);
  r = await call('GET', '/orders?limit=1000', { token: A.token });
  check('Limit above 50 (400)', r.status === 400, `got ${r.status}`);

  // ---------- Admin views ----------
  r = await call('GET', '/admin/orders?status=delivered&limit=50', { token: ADMIN.token });
  const found = r.data?.items?.find((o) => o.id === o3.id);
  check('Admin list shows the order with customer name and email', r.status === 200 && found?.user?.email === A.email && !('password' in (found?.user || {})), `got ${r.status}`);
  r = await call('GET', `/admin/orders/${o3.id}`, { token: ADMIN.token });
  check('Admin gets one order (200)', r.status === 200 && r.data?.user?.email === A.email, `got ${r.status}`);
  r = await call('GET', '/admin/orders/abc', { token: ADMIN.token });
  check('Admin get with invalid id (400)', r.status === 400, `got ${r.status}`);
  r = await call('GET', `/admin/orders/${ZERO_ID}`, { token: ADMIN.token });
  check('Admin get unknown order (404)', r.status === 404, `got ${r.status}`);
  r = await adminStatus(ZERO_ID, 'shipped');
  check('Admin status change on unknown order (404)', r.status === 404, `got ${r.status}`);
  r = await call('PATCH', '/admin/orders/abc/status', { token: ADMIN.token, body: { status: 'shipped' } });
  check('Admin status change with invalid id (400)', r.status === 400, `got ${r.status}`);
}

async function main() {
  await mongoose.connect(env.MONGO_URI);
  try {
    await run();
  } catch (err) {
    failed++;
    console.error(`\nTest run crashed: ${err.message}`);
    console.error('Is the server running (npm run dev)?');
  } finally {
    const re = new RegExp(`^Test ${stamp} `);
    const users = await User.find({ email: new RegExp(`^test_(a|b|c\\d|admin)_${stamp}@`) }).select('_id');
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