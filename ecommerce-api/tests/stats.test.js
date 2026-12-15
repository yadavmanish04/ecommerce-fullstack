const mongoose = require('mongoose');
const { connect, disconnect } = require('./helpers/db');
const h = require('./helpers/api');
const { api, uid } = h;
const Order = require('../src/models/Order');
const { parseISTDay } = require('../src/utils/dates');

const ObjectId = mongoose.Types.ObjectId;
const D = (n) => `2024-03-${String(n).padStart(2, '0')}`;
const at = (day, hh = 0, mm = 0) => new Date(parseISTDay(day).getTime() + (hh * 60 + mm) * 60000);

let admin, buyer, A, B;

function rawOrder({ status, pay = 'unpaid', paidAt = null, createdAt, lines, shipping = 0 }) {
  const items = lines.map(([p, qty]) => ({
    product: new ObjectId(p.id), name: p.name, slug: p.slug, image: null,
    price: p.price, quantity: qty, lineTotal: p.price * qty,
  }));
  const subtotal = items.reduce((s, i) => s + i.lineTotal, 0);
  return {
    _id: new ObjectId(),
    user: new ObjectId(buyer.id),
    items,
    shippingAddress: { ...h.ADDRESS, line2: '' },
    subtotal,
    shippingFee: shipping,
    totalAmount: subtotal + shipping,
    status,
    statusHistory: [{ status: 'pending_payment', at: createdAt, by: new ObjectId(buyer.id) }],
    payment: {
      status: pay,
      ...(paidAt && { razorpayOrderId: `order_s_${uid()}`, razorpayPaymentId: `pay_s_${uid()}`, paidAt }),
    },
    expiresAt: new Date(createdAt.getTime() + 30 * 60000),
    idempotencyKey: `stats-${uid()}`,
    createdAt,
    updatedAt: createdAt,
    __v: 0,
  };
}

beforeAll(async () => {
  await connect();
  admin = await h.makeAdmin();
  buyer = await h.directUser();
  const category = await h.createCategory(admin);
  A = await h.createProduct(admin, category, { price: 10000 });
  B = await h.createProduct(admin, category, { price: 5000 });

  await Order.collection.insertMany([
    // 20000, 10 tareekh
    rawOrder({ status: 'delivered', pay: 'paid', paidAt: at(D(10), 10), createdAt: at(D(10), 9, 50), lines: [[A, 2]] }),
    // 14900: IST 00:30 par paid (UTC mein pichla din!)
    rawOrder({ status: 'paid', pay: 'paid', paidAt: at(D(11), 0, 30), createdAt: at(D(11), 0, 20), lines: [[B, 2]], shipping: 4900 }),
    // paid hua phir cancel + refund: revenue mein nahi, refunded mein
    rawOrder({ status: 'cancelled', pay: 'refunded', paidAt: at(D(12), 12), createdAt: at(D(12), 11, 50), lines: [[A, 1]], shipping: 4900 }),
    // kabhi paid nahi hua
    rawOrder({ status: 'pending_payment', createdAt: at(D(12), 8), lines: [[B, 1]], shipping: 4900 }),
  ]);
});
afterAll(disconnect);

const stats = (path) => api().get(`/api/v1/admin/stats${path}`).set(admin.auth);
const RANGE = `from=${D(10)}&to=${D(12)}`;

describe('overview', () => {
  test('revenue counts only paid orders; refunds are shown separately', async () => {
    const { status, body } = await stats(`/overview?${RANGE}`);
    expect(status).toBe(200);
    expect(body.unit).toBe('paise');
    expect(body.revenue).toMatchObject({
      net: 34900, paidOrders: 2, unitsSold: 4, averageOrderValue: 17450,
      refunded: 14900, refundedOrders: 1, gross: 49800,
    });
    expect(body.ordersByStatus).toMatchObject({ delivered: 1, paid: 1, cancelled: 1, pending_payment: 1, shipped: 0, total: 4 });
    expect(body.newCustomers).toBe(0);
  });

  test('days follow IST: the 00:30 IST order belongs to its own day', async () => {
    expect((await stats(`/overview?from=${D(11)}&to=${D(11)}`)).body.revenue).toMatchObject({ net: 14900, paidOrders: 1 });
    expect((await stats(`/overview?from=${D(10)}&to=${D(10)}`)).body.revenue).toMatchObject({ net: 20000, paidOrders: 1 });
  });

  test('an empty range is all zeros (no divide-by-zero)', async () => {
    const { body } = await stats('/overview?from=2001-01-01&to=2001-01-02');
    expect(body.revenue).toMatchObject({ net: 0, gross: 0, paidOrders: 0, averageOrderValue: 0 });
    expect(body.ordersByStatus.total).toBe(0);
  });

  test.each(['from=2024-02-30', 'from=2024-03-10&to=2024-03-01', 'from=2020-01-01&to=2024-01-01', 'from=2024-1-1'])(
    'bad range "%s" is a 400',
    async (q) => {
      expect((await stats(`/overview?${q}`)).status).toBe(400);
    }
  );
});

describe('sales series', () => {
  test('one entry per day, empty days are 0, totals match', async () => {
    const { body } = await stats(`/sales?${RANGE}`);
    expect(body.series.map((s) => s.period)).toEqual([D(10), D(11), D(12)]);
    expect(body.series.map((s) => s.revenue)).toEqual([20000, 14900, 0]);
    expect(body.series.map((s) => s.orders)).toEqual([1, 1, 0]);
    expect(body.totals).toEqual({ revenue: 34900, orders: 2 });
  });

  test('monthly buckets', async () => {
    const { body } = await stats('/sales?from=2024-02-20&to=2024-04-05&interval=month');
    expect(body.series.map((s) => [s.period, s.revenue])).toEqual([['2024-02', 0], ['2024-03', 34900], ['2024-04', 0]]);
  });
});

describe('top products', () => {
  test('cancelled orders do not count; ties are broken by the second key', async () => {
    const byRevenue = (await stats(`/top-products?${RANGE}`)).body.items;
    expect(byRevenue.map((i) => i.productId)).toEqual([A.id, B.id]);
    expect(byRevenue[0]).toMatchObject({ unitsSold: 2, revenue: 20000, orders: 1, name: A.name });
    expect(byRevenue[1]).toMatchObject({ unitsSold: 2, revenue: 10000 });

    const byUnits = (await stats(`/top-products?${RANGE}&by=units`)).body.items;
    expect(byUnits.map((i) => i.productId)).toEqual([A.id, B.id]); // units barabar, revenue se A aage
  });
});

describe('low stock', () => {
  test('lists active products at or below the threshold, lowest first', async () => {
    const cat = await h.createCategory(admin);
    const empty = await h.createProduct(admin, cat, { stock: 0 });
    const low = await h.createProduct(admin, cat, { stock: 3 });
    await h.createProduct(admin, cat, { stock: 50 });

    const { body } = await stats('/low-stock?threshold=5');
    const ids = body.items.map((i) => i.id);
    expect(ids.indexOf(empty.id)).toBeLessThan(ids.indexOf(low.id));
    expect(body.items.every((i) => i.stock <= 5)).toBe(true);
    expect(body.outOfStock).toBeGreaterThanOrEqual(1);
  });
});