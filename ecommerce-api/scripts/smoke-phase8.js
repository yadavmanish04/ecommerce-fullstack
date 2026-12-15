const mongoose = require('mongoose');
const env = require('../src/config/env');
const { TTLCache } = require('../src/utils/ttlCache');
const { parseISTDay, formatISTDay, resolveRange, listBuckets } = require('../src/utils/dates');
const User = require('../src/models/User');
const Product = require('../src/models/Product');
const Category = require('../src/models/Category');
const Cart = require('../src/models/Cart');
const Order = require('../src/models/Order');

const BASE = `http://localhost:${env.PORT}/api/v1`;
const stamp = Date.now();
const DAY = 24 * 60 * 60 * 1000;
const ObjectId = mongoose.Types.ObjectId;
const N = (s) => `Test ${stamp} ${s}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const eq = (obj, expected) => !!obj && Object.entries(expected).every(([k, v]) => obj[k] === v);

const ADDR = {
  fullName: 'Test Buyer',
  phone: '9876543210',
  line1: '12 MG Road',
  line2: '',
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

async function call(method, url, { body, token } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(BASE + url, { method, headers, body: body ? JSON.stringify(body) : undefined });
  const text = await res.text();
  let data = text;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {}
  return { status: res.status, data, headers: res.headers };
}

// ---------- Unit tests (server ki zaroorat nahi) ----------

async function unitTests() {
  // Dates
  check('IST day parse/format round trip (leap day)', formatISTDay(parseISTDay('2024-02-29')) === '2024-02-29');
  check('IST midnight is 18:30 UTC of the previous day', parseISTDay('2024-03-10').toISOString() === '2024-03-09T18:30:00.000Z');
  check('Impossible dates are rejected', parseISTDay('2023-02-29') === null && parseISTDay('2024-13-01') === null && parseISTDay('abc') === null);

  const rg = resolveRange({ from: '2024-01-01', to: '2024-01-31' });
  check('resolveRange: 31 days, start inclusive and end exclusive (IST)', rg.days === 31 && rg.start.toISOString() === '2023-12-31T18:30:00.000Z' && rg.end.toISOString() === '2024-01-31T18:30:00.000Z');

  let threw = false;
  try {
    resolveRange({ from: '2024-02-01', to: '2024-01-01' });
  } catch (e) {
    threw = e.status === 400;
  }
  check('resolveRange: from after to throws a 400', threw);

  threw = false;
  try {
    resolveRange({ from: '2020-01-01', to: '2024-01-01' });
  } catch (e) {
    threw = e.status === 400;
  }
  check('resolveRange: a range above 366 days throws a 400', threw);

  check('listBuckets (month) crosses months', same(listBuckets({ from: '2023-02-27', to: '2023-04-02', days: 35 }, 'month'), ['2023-02', '2023-03', '2023-04']));
  check('listBuckets (day) includes the leap day', same(listBuckets({ from: '2024-02-28', to: '2024-03-01', days: 3 }, 'day'), ['2024-02-28', '2024-02-29', '2024-03-01']));

  // TTLCache
  const loaderFor = (counter) => async () => {
    counter.n++;
    await sleep(25);
    return { call: counter.n };
  };

  let cnt = { n: 0 };
  let c = new TTLCache();
  let a = await c.getOrLoad('k', 500, loaderFor(cnt));
  let b = await c.getOrLoad('k', 500, loaderFor(cnt));
  check('TTLCache: first call is a miss, second is a hit, loader ran once', !a.hit && b.hit && cnt.n === 1 && b.data.call === 1);

  cnt = { n: 0 };
  c = new TTLCache();
  const rs = await Promise.all(Array.from({ length: 5 }, () => c.getOrLoad('s', 500, loaderFor(cnt))));
  check('TTLCache: 5 simultaneous requests run the loader only once (no stampede)', cnt.n === 1 && rs.filter((x) => !x.hit).length === 1);

  cnt = { n: 0 };
  c = new TTLCache();
  await c.getOrLoad('e', 30, loaderFor(cnt));
  await sleep(80);
  a = await c.getOrLoad('e', 30, loaderFor(cnt));
  check('TTLCache: an entry expires after its TTL', !a.hit && cnt.n === 2);

  let fails = 0;
  c = new TTLCache();
  const bad = async () => {
    fails++;
    throw new Error('boom');
  };
  await c.getOrLoad('f', 500, bad).catch(() => {});
  await c.getOrLoad('f', 500, bad).catch(() => {});
  a = await c.getOrLoad('f', 500, async () => 'ok');
  check('TTLCache: errors are not cached', fails === 2 && a.data === 'ok' && !a.hit);

  cnt = { n: 0 };
  c = new TTLCache();
  await c.getOrLoad('z', 0, loaderFor(cnt));
  await c.getOrLoad('z', 0, loaderFor(cnt));
  check('TTLCache: ttl 0 disables caching', cnt.n === 2 && c.size === 0);

  c = new TTLCache({ maxEntries: 2 });
  for (const k of ['x', 'y', 'w']) await c.getOrLoad(k, 1000, async () => k);
  check('TTLCache: never holds more than maxEntries', c.size <= 2, `size ${c.size}`);
}

// ---------- Ek khaali saal dhundo, taaki asli data se na takraye ----------

async function pickFreeYear() {
  for (let i = 0; i < 15; i++) {
    const y = 2001 + ((stamp + i) % 15);
    const from = new Date(Date.UTC(y, 0, 1) - 6 * 3600000);
    const to = new Date(Date.UTC(y + 1, 0, 1));
    const range = { $gte: from, $lt: to };
    const busy =
      (await Order.exists({ $or: [{ createdAt: range }, { 'payment.paidAt': range }] })) ||
      (await User.exists({ createdAt: range }));
    if (!busy) return y;
  }
  throw new Error('Could not find an empty year for the test data');
}

async function run() {
  let r;
  await unitTests();

  const Y = await pickFreeYear();
  const d = (n) => `${Y}-03-${String(n).padStart(2, '0')}`;
  const at = (day, h = 0, m = 0) => new Date(parseISTDay(day).getTime() + (h * 60 + m) * 60000);

  async function mkUser(tag) {
    const email = `test_p8_${tag}_${stamp}@example.com`;
    const res = await call('POST', '/auth/signup', { body: { name: `User ${tag}`, email, password: 'Password123' } });
    return { token: res.data?.token, id: res.data?.user?.id, email };
  }

  const ADMIN = await mkUser('admin');
  const BUYER = await mkUser('buyer');
  await User.updateOne({ email: ADMIN.email }, { role: 'admin' });
  check('Test users ready', [ADMIN, BUYER].every((u) => u.token && u.id));
  const get = (path, token = ADMIN.token) => call('GET', `/admin/stats${path}`, { token });

  // ---------- Products ----------
  r = await call('POST', '/categories', { token: ADMIN.token, body: { name: N('Stats') } });
  const category = r.data;

  const mkP = async (label, price, stock, extra = {}) => {
    const res = await call('POST', '/products', {
      token: ADMIN.token,
      body: { name: N(label), price, stock, category: category.id, ...extra },
    });
    const p = res.data;
    return { id: p?.id, oid: p?.id ? new ObjectId(p.id) : null, name: p?.name, slug: p?.slug, price };
  };

  const p1 = await mkP('P1', 10000, 50);
  const p2 = await mkP('P2', 5000, 50);
  const p3 = await mkP('P3', 30000, 50);
  const ghost = { oid: new ObjectId(), name: 'Ghost product', slug: 'ghost-product', price: 7000 }; // DB mein hai hi nahi
  p2.snapshot = 'Old P2 name'; // orders mein purana naam, product ka naam ab alag
  check('Test products ready', [p1, p2, p3].every((p) => p.id));

  const ls0 = await mkP('LS0', 100, 0);
  const ls1 = await mkP('LS1', 100, 3);
  const ls2 = await mkP('LS2', 100, 5);
  const ls3 = await mkP('LS3', 100, 6);
  const lsx = await mkP('LSX inactive', 100, 1, { isActive: false });
  check('Low-stock test products ready', [ls0, ls1, ls2, ls3, lsx].every((p) => p.id));

  // ---------- Orders (raw insert: dates khud tay karte hain) ----------
  let seq = 0;
  const buyerOid = new ObjectId(BUYER.id);
  function order({ status, pay = 'unpaid', paidAt = null, createdAt, lines, shipping = 0 }) {
    seq++;
    const items = lines.map(([p, qty]) => ({
      product: p.oid,
      name: p.snapshot ?? p.name,
      slug: p.slug,
      image: null,
      price: p.price,
      quantity: qty,
      lineTotal: p.price * qty,
    }));
    const subtotal = items.reduce((s, i) => s + i.lineTotal, 0);
    return {
      _id: new ObjectId(),
      user: buyerOid,
      items,
      shippingAddress: ADDR,
      subtotal,
      shippingFee: shipping,
      totalAmount: subtotal + shipping,
      status,
      statusHistory: [{ status: 'pending_payment', at: createdAt, by: buyerOid }],
      payment: {
        status: pay,
        ...(paidAt && { razorpayOrderId: `order_p8_${stamp}_${seq}`, razorpayPaymentId: `pay_p8_${stamp}_${seq}`, paidAt }),
      },
      expiresAt: new Date(createdAt.getTime() + 30 * 60000),
      idempotencyKey: `p8-${stamp}-${seq}`,
      createdAt,
      updatedAt: createdAt,
      __v: 0,
    };
  }

  await Order.collection.insertMany([
    // o1: net 20000
    order({ status: 'delivered', pay: 'paid', paidAt: at(d(10), 10), createdAt: at(d(10), 9, 50), lines: [[p1, 2]] }),
    // o2: IST 23:59 par paid, net 25000
    order({ status: 'shipped', pay: 'paid', paidAt: at(d(10), 23, 59), createdAt: at(d(10), 23, 49), lines: [[p1, 1], [p2, 3]] }),
    // o3: IST 00:30 (UTC mein pichla din!), net 14900
    order({ status: 'paid', pay: 'paid', paidAt: at(d(11), 0, 30), createdAt: at(d(11), 0, 20), lines: [[p2, 2]], shipping: 4900 }),
    // o4: paid hua phir cancel + refund: refunded 14900
    order({ status: 'cancelled', pay: 'refunded', paidAt: at(d(12), 12), createdAt: at(d(12), 11, 50), lines: [[p1, 1]], shipping: 4900 }),
    // o5: kabhi paid nahi hua
    order({ status: 'cancelled', pay: 'unpaid', createdAt: at(d(12), 8), lines: [[p3, 1]] }),
    // o6: pending
    order({ status: 'pending_payment', pay: 'unpaid', createdAt: at(d(13), 10), lines: [[p2, 1]], shipping: 4900 }),
    // o7: ThikDin 14 ke 00:00 IST par paid: net 30000
    order({ status: 'paid', pay: 'paid', paidAt: at(d(14), 0, 0), createdAt: at(d(13), 23, 50), lines: [[p3, 1]] }),
    // o8: cancelled, refund fail hua: refunded 20000
    order({ status: 'cancelled', pay: 'refund_failed', paidAt: at(d(13), 9, 10), createdAt: at(d(13), 9), lines: [[p1, 2]] }),
    // o9: range ke baad (16 tareekh): net 14900
    order({ status: 'delivered', pay: 'paid', paidAt: at(d(16), 15), createdAt: at(d(16), 14, 50), lines: [[p1, 1]], shipping: 4900 }),
    // o10: range se pehle (9 tareekh 23:59 IST): net 14900
    order({ status: 'delivered', pay: 'paid', paidAt: at(d(9), 23, 59), createdAt: at(d(9), 23, 49), lines: [[p1, 1]], shipping: 4900 }),
    // o11: June mein, product ab DB mein nahi: net 11900
    order({ status: 'delivered', pay: 'paid', paidAt: at(`${Y}-06-15`, 10), createdAt: at(`${Y}-06-15`, 9, 50), lines: [[ghost, 1]], shipping: 4900 }),
  ]);

  const cust = (tag, role, day, h) => ({
    name: `Cust ${tag}`,
    email: `test_p8_c${tag}_${stamp}@example.com`,
    password: 'x',
    role,
    createdAt: at(day, h),
    updatedAt: at(day, h),
    __v: 0,
  });
  await User.collection.insertMany([
    cust(1, 'user', d(10), 10),
    cust(2, 'admin', d(11), 10),
    cust(3, 'user', d(12), 10),
    cust(4, 'user', d(14), 10),
    cust(5, 'user', d(16), 10),
  ]);

  r = await call('DELETE', `/products/${p3.id}`, { token: ADMIN.token });
  check('P3 soft-deleted (204)', r.status === 204, `got ${r.status}`);

  // ---------- Access control ----------
  for (const path of ['/overview', '/sales', '/top-products', '/low-stock']) {
    r = await get(path, null);
    check(`${path} without token (401)`, r.status === 401, `got ${r.status}`);
    r = await get(path, BUYER.token);
    check(`${path} as normal user (403)`, r.status === 403, `got ${r.status}`);
  }

  r = await get('/overview');
  check('Admin stats are sent with Cache-Control: no-store', /no-store/.test(r.headers.get('cache-control') || ''), `got ${r.headers.get('cache-control')}`);

  // ---------- Validation ----------
  const fromYear = `${Y}-01-01`;
  const to366 = formatISTDay(new Date(parseISTDay(fromYear).getTime() + 365 * DAY));
  const to367 = formatISTDay(new Date(parseISTDay(fromYear).getTime() + 366 * DAY));

  const badOverview = [
    ['wrong date format', 'from=2001-1-1'],
    ['text instead of a date', 'from=abc'],
    ['30 February', `from=${Y}-02-30`],
    ['month 13', `from=${Y}-13-01`],
    ['from after to', `from=${d(14)}&to=${d(10)}`],
    ['range of 367 days', `from=${fromYear}&to=${to367}`],
    ['from given twice', `from=${d(1)}&from=${d(2)}`],
  ];
  for (const [label, q] of badOverview) {
    r = await get(`/overview?${q}`);
    check(`Overview rejects ${label} (400)`, r.status === 400, `got ${r.status}`);
  }

  r = await get(`/overview?from=${fromYear}&to=${to366}`);
  check('Overview accepts exactly 366 days (200)', r.status === 200 && r.data?.range?.days === 366, `got ${r.status}`);

  for (const [label, path] of [
    ['unknown interval', '/sales?interval=bogus'],
    ['top-products limit 0', '/top-products?limit=0'],
    ['top-products limit 21', '/top-products?limit=21'],
    ['top-products unknown "by"', '/top-products?by=bogus'],
    ['low-stock limit 1000', '/low-stock?limit=1000'],
    ['low-stock negative threshold', '/low-stock?threshold=-1'],
  ]) {
    r = await get(path);
    check(`Rejects ${label} (400)`, r.status === 400, `got ${r.status}`);
  }

  // ---------- Default range ----------
  r = await get('/overview');
  const today = formatISTDay(new Date());
  check(
    'Default range is the last 30 days ending today (IST)',
    r.status === 200 && r.data?.range?.days === 30 && r.data.range.to === today && r.data.range.from === formatISTDay(new Date(parseISTDay(today).getTime() - 29 * DAY)),
    `got ${JSON.stringify(r.data?.range)}`
  );
  r = await get(`/overview?to=${d(14)}`);
  check('Only "to" given: 30 days ending there', r.status === 200 && r.data?.range?.days === 30 && r.data.range.from === formatISTDay(new Date(Date.UTC(Y, 2, 14) - 29 * DAY)), `got ${JSON.stringify(r.data?.range)}`);

  // ---------- Overview: main range ----------
  r = await get(`/overview?from=${d(10)}&to=${d(14)}`);
  const ov = r.data;
  check('Overview (200) echoes the range, IST and paise', r.status === 200 && ov?.range?.from === d(10) && ov.range.to === d(14) && ov.range.days === 5 && ov.range.timezone === 'Asia/Kolkata' && ov.unit === 'paise', `got ${r.status} ${JSON.stringify(ov?.range)}`);
  check('Net revenue 89900 from 4 orders (cancelled, refunded, unpaid and out-of-range are excluded)', eq(ov?.revenue, { net: 89900, paidOrders: 4 }), `got ${JSON.stringify(ov?.revenue)}`);
  check('Units sold 9, average order value 22475', eq(ov?.revenue, { unitsSold: 9, averageOrderValue: 22475 }), `got ${JSON.stringify(ov?.revenue)}`);
  check('Refunded 34900 over 2 orders (refunded + refund_failed), gross 124800', eq(ov?.revenue, { refunded: 34900, refundedOrders: 2, gross: 124800 }), `got ${JSON.stringify(ov?.revenue)}`);
  check('Orders by status (by creation date): 1 pending, 2 paid, 1 shipped, 1 delivered, 3 cancelled, total 8', eq(ov?.ordersByStatus, { pending_payment: 1, paid: 2, shipped: 1, delivered: 1, cancelled: 3, total: 8 }), `got ${JSON.stringify(ov?.ordersByStatus)}`);
  check('New customers: 3 (the admin account is not a customer)', ov?.newCustomers === 3, `got ${ov?.newCustomers}`);

  // ---------- Boundaries aur IST ----------
  r = await get(`/overview?from=${d(14)}&to=${d(14)}`);
  check('Order paid at exactly 00:00 IST belongs to that day (start inclusive)', eq(r.data?.revenue, { net: 30000, paidOrders: 1 }), `got ${JSON.stringify(r.data?.revenue)}`);

  r = await get(`/overview?from=${d(10)}&to=${d(13)}`);
  check('The same order is excluded when the range ends the day before (end exclusive)', eq(r.data?.revenue, { net: 59900, paidOrders: 3, unitsSold: 8 }), `got ${JSON.stringify(r.data?.revenue)}`);

  r = await get(`/overview?from=${d(11)}&to=${d(11)}`);
  check('Order at 00:30 IST counts for that IST day (a UTC-based query would lose it)', eq(r.data?.revenue, { net: 14900, paidOrders: 1 }), `got ${JSON.stringify(r.data?.revenue)}`);

  r = await get(`/overview?from=${d(10)}&to=${d(10)}`);
  check('Order at 23:59 IST stays on its own day', eq(r.data?.revenue, { net: 45000, paidOrders: 2 }), `got ${JSON.stringify(r.data?.revenue)}`);

  r = await get(`/overview?from=${d(9)}&to=${d(9)}`);
  check('A single day range works (the order before the main range)', eq(r.data?.revenue, { net: 14900, paidOrders: 1 }), `got ${JSON.stringify(r.data?.revenue)}`);

  r = await get(`/overview?from=${d(10)}&to=${d(16)}`);
  check('Wider range picks up the later order and the 4th new customer', eq(r.data?.revenue, { net: 104800, paidOrders: 5 }) && r.data?.newCustomers === 4, `got ${JSON.stringify(r.data?.revenue)} ${r.data?.newCustomers}`);

  r = await get(`/overview?from=${Y}-01-01&to=${Y}-01-02`);
  check('Empty range: zeros everywhere, no divide-by-zero', eq(r.data?.revenue, { gross: 0, net: 0, refunded: 0, paidOrders: 0, averageOrderValue: 0, unitsSold: 0 }) && eq(r.data?.ordersByStatus, { pending_payment: 0, paid: 0, shipped: 0, delivered: 0, cancelled: 0, total: 0 }) && r.data?.newCustomers === 0, `got ${JSON.stringify(r.data)}`);

  // ---------- Sales ----------
  r = await get(`/sales?from=${d(10)}&to=${d(14)}`);
  const ser = r.data?.series ?? [];
  check('Sales series has one entry per day (zero-filled), interval defaults to day', r.status === 200 && r.data?.interval === 'day' && same(ser.map((x) => x.period), [d(10), d(11), d(12), d(13), d(14)]), `got ${JSON.stringify(ser.map((x) => x.period))}`);
  check('Daily revenue [45000, 14900, 0, 0, 30000] and orders [2, 1, 0, 0, 1]', same(ser.map((x) => x.revenue), [45000, 14900, 0, 0, 30000]) && same(ser.map((x) => x.orders), [2, 1, 0, 0, 1]), `got ${JSON.stringify(ser)}`);
  check('Cancelled and refunded days show 0 (D12, D13)', ser[2]?.revenue === 0 && ser[3]?.revenue === 0);
  check('Totals match the overview (89900, 4 orders)', eq(r.data?.totals, { revenue: 89900, orders: 4 }), `got ${JSON.stringify(r.data?.totals)}`);

  const spanDays = Math.round((Date.UTC(Y, 3, 2) - Date.UTC(Y, 1, 27)) / DAY) + 1;
  r = await get(`/sales?from=${Y}-02-27&to=${Y}-04-02`);
  check(`Day series across months has ${spanDays} entries`, r.status === 200 && r.data?.series?.length === spanDays && r.data.totals.revenue === 119700 && r.data.totals.orders === 6, `got ${r.data?.series?.length} ${JSON.stringify(r.data?.totals)}`);

  r = await get(`/sales?from=${Y}-02-27&to=${Y}-04-02&interval=month`);
  check('Monthly series: Feb 0, Mar 119700 (6 orders), Apr 0', r.status === 200 && same(r.data?.series?.map((x) => x.period), [`${Y}-02`, `${Y}-03`, `${Y}-04`]) && same(r.data.series.map((x) => x.revenue), [0, 119700, 0]) && same(r.data.series.map((x) => x.orders), [0, 6, 0]), `got ${JSON.stringify(r.data?.series)}`);

  // ---------- Top products ----------
  r = await get(`/top-products?from=${d(10)}&to=${d(14)}`);
  let rows = r.data?.items ?? [];
  const row = (p) => rows.find((x) => x.productId === p.id);
  check('Top by revenue: P1 (30000), P3 (30000, fewer units), P2 (25000)', same(rows.map((x) => x.productId), [p1.id, p3.id, p2.id]), `got ${JSON.stringify(rows)}`);
  check('P1: 3 units, 30000, 2 orders (cancelled and refund_failed orders do not count)', eq(row(p1), { unitsSold: 3, revenue: 30000, orders: 2 }), `got ${JSON.stringify(row(p1))}`);
  check('P2: 5 units, 25000, 2 orders', eq(row(p2), { unitsSold: 5, revenue: 25000, orders: 2 }), `got ${JSON.stringify(row(p2))}`);
  check('P3: 1 unit, 30000, 1 order', eq(row(p3), { unitsSold: 1, revenue: 30000, orders: 1 }), `got ${JSON.stringify(row(p3))}`);
  check('Name is the current product name (not the old one in the order)', row(p2)?.name === p2.name && row(p2)?.slug === p2.slug, `got ${row(p2)?.name}`);
  check('Soft-deleted product is flagged isActive=false, active one has its stock', row(p3)?.isActive === false && row(p1)?.isActive === true && row(p1)?.currentStock === 50);
  check('Sales amounts exclude shipping (line totals only)', row(p2)?.revenue === 25000);

  r = await get(`/top-products?from=${d(10)}&to=${d(14)}&by=units`);
  check('Top by units: P2 (5), P1 (3), P3 (1)', same(r.data?.items?.map((x) => x.productId), [p2.id, p1.id, p3.id]), `got ${JSON.stringify(r.data?.items?.map((x) => x.unitsSold))}`);

  r = await get(`/top-products?from=${d(10)}&to=${d(14)}&limit=2`);
  check('limit=2 keeps the top two', same(r.data?.items?.map((x) => x.productId), [p1.id, p3.id]), `got ${r.data?.items?.length}`);

  r = await get(`/top-products?from=${Y}-06-15&to=${Y}-06-15`);
  rows = r.data?.items ?? [];
  check('A product that no longer exists falls back to the name saved in the order', rows.length === 1 && rows[0].productId === ghost.oid.toString() && rows[0].name === 'Ghost product' && rows[0].slug === null && rows[0].currentStock === null && rows[0].isActive === false && rows[0].unitsSold === 1 && rows[0].revenue === 7000, `got ${JSON.stringify(rows)}`);

  r = await get(`/top-products?from=${Y}-01-01&to=${Y}-01-02`);
  check('Top products for an empty range is an empty list (200)', r.status === 200 && r.data?.items?.length === 0, `got ${r.status}`);

  // ---------- Low stock ----------
  r = await get('/low-stock?threshold=5&limit=100');
  const lows = r.data?.items ?? [];
  const idx = (p) => lows.findIndex((x) => x.id === p.id);
  check('Low stock includes stock 0, 3 and 5', r.status === 200 && idx(ls0) >= 0 && idx(ls1) >= 0 && idx(ls2) >= 0, `got ${r.status}`);
  check('Low stock excludes stock 6 and inactive products', idx(ls3) === -1 && idx(lsx) === -1);
  check('Lowest stock comes first', idx(ls0) < idx(ls1) && idx(ls1) < idx(ls2) && lows.every((x, i) => i === 0 || lows[i - 1].stock <= x.stock));
  check('Every item is at or below the threshold; counts are sensible', lows.every((x) => x.stock <= 5) && r.data?.total >= 3 && r.data?.outOfStock >= 1 && r.data?.threshold === 5, `got ${r.data?.total}/${r.data?.outOfStock}`);
  check('Items carry name, slug, price and category', !!lows[idx(ls1)]?.name && !!lows[idx(ls1)]?.slug && lows[idx(ls1)]?.price === 100 && !!lows[idx(ls1)]?.category?.slug);

  r = await get('/low-stock?threshold=5&limit=1');
  check('limit=1 returns one item (the lowest stock, 0)', r.data?.items?.length === 1 && r.data.items[0].stock === 0, `got ${JSON.stringify(r.data?.items)}`);

  r = await get('/low-stock?threshold=0&limit=100');
  check('threshold=0 returns only out-of-stock products', r.data?.items?.every((x) => x.stock === 0) && r.data.items.some((x) => x.id === ls0.id) && !r.data.items.some((x) => x.id === ls1.id));

  // ---------- Cache (smoke test ke liye band hona chahiye) ----------
  const first = await get(`/overview?from=${d(10)}&to=${d(14)}`);
  await Order.collection.insertOne(order({ status: 'paid', pay: 'paid', paidAt: at(d(12), 15), createdAt: at(d(12), 14, 50), lines: [[p2, 1]] }));
  const second = await get(`/overview?from=${d(10)}&to=${d(14)}`);
  check(
    'Stats cache is off for this test (new data shows up immediately, X-Cache stays MISS)',
    first.headers.get('x-cache') === 'MISS' && second.headers.get('x-cache') === 'MISS' && eq(second.data?.revenue, { net: 94900, paidOrders: 5 }),
    'Remove STATS_CACHE_TTL_SECONDS from .env (or set 0) and restart the server'
  );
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
    const users = await User.find({ email: new RegExp(`^test_p8_[a-z0-9]+_${stamp}@`) }).select('_id');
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