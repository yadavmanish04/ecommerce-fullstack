const { connect, disconnect } = require('./helpers/db');
const h = require('./helpers/api');
const { api, uid, sorted, must } = h;
const Order = require('../src/models/Order');

let admin, category;

beforeAll(async () => {
  await connect();
  admin = await h.makeAdmin();
  category = await h.createCategory(admin);
});
afterAll(disconnect);

const product = (opts) => h.createProduct(admin, category, opts);
const cancel = (user, order) => api().post(`/api/v1/orders/${order.id}/cancel`).set(user.auth);
const adminStatus = (order, status) =>
  api().patch(`/api/v1/admin/orders/${order.id}/status`).set(admin.auth).send({ status });
const markPaid = (order) =>
  Order.updateOne({ _id: order.id }, { $set: { status: 'paid', 'payment.status': 'paid' } });

describe('placing an order', () => {
  test('needs an Idempotency-Key, a non-empty cart and a valid address', async () => {
    const user = await h.directUser();

    const noKey = await api().post('/api/v1/orders').set(user.auth).send({ shippingAddress: h.ADDRESS });
    expect(noKey.status).toBe(400);

    expect((await h.placeOrder(user)).status).toBe(400); // khali cart

    const p = await product();
    await h.addToCart(user, p, 1);
    const bad = await h.placeOrder(user, { address: { ...h.ADDRESS, phone: '12345', postalCode: '1' } });
    expect(bad.status).toBe(400);
    expect(bad.body.details.map((d) => d.field)).toEqual(
      expect.arrayContaining(['shippingAddress.phone', 'shippingAddress.postalCode'])
    );
    expect(await h.stockOf(p)).toBe(10); // fail hui request ne stock nahi chheda
  });

  test('totals, status and items come from the server; the client cannot set them', async () => {
    const user = await h.directUser();
    const other = await h.directUser();
    const p1 = await product({ price: 1000, stock: 10 });
    const p2 = await product({ price: 2500, stock: 5 });
    await h.addToCart(user, p1, 2);
    await h.addToCart(user, p2, 1);

    const res = await api()
      .post('/api/v1/orders')
      .set(user.auth)
      .set('Idempotency-Key', `k-${uid()}-abc`)
      .send({
        shippingAddress: h.ADDRESS,
        totalAmount: 1, subtotal: 1, shippingFee: 0, status: 'paid', user: other.id, items: [],
      });

    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      status: 'pending_payment',
      user: user.id,
      subtotal: 4500,
      shippingFee: 4900, // 499 se kam, to shipping
      totalAmount: 9400,
    });
    expect(res.body.items).toHaveLength(2);
    expect(res.body).not.toHaveProperty('idempotencyKey');
    expect(res.body.payment.status).toBe('unpaid');
    expect(res.body.expiresAt).toBeDefined();

    expect(await h.stockOf(p1)).toBe(8);
    expect(await h.stockOf(p2)).toBe(4);
    expect((await api().get('/api/v1/cart').set(user.auth)).body.items).toEqual([]);
  });

  test('free shipping starts exactly at the threshold', async () => {
    const user = await h.directUser();
    const at = await product({ price: 49900 });
    const below = await product({ price: 49899 });

    expect((await h.orderFor(user, at)).shippingFee).toBe(0);
    expect((await h.orderFor(user, below)).shippingFee).toBe(4900);
  });

  test('an old order keeps the price and name it was placed at (snapshot)', async () => {
    const user = await h.directUser();
    const p = await product({ price: 1000 });
    const order = await h.orderFor(user, p, 2);

    await api().put(`/api/v1/products/${p.id}`).set(admin.auth).send({ price: 5000, name: `Renamed ${uid()}` });

    const res = await api().get(`/api/v1/orders/${order.id}`).set(user.auth);
    expect(res.body.items[0]).toMatchObject({ price: 1000, name: p.name, quantity: 2 });
    expect(res.body.totalAmount).toBe(order.totalAmount);
  });

  test('problem items give a 409 that lists every problem, and nothing changes', async () => {
    const user = await h.directUser();
    const low = await product({ stock: 5 });
    const gone = await product({ stock: 5 });
    await h.addToCart(user, low, 3);
    await h.addToCart(user, gone, 1);
    await api().put(`/api/v1/products/${low.id}`).set(admin.auth).send({ stock: 1 });
    await api().delete(`/api/v1/products/${gone.id}`).set(admin.auth);

    const res = await h.placeOrder(user);
    expect(res.status).toBe(409);
    expect(res.body.details.map((d) => d.issue).sort()).toEqual(['insufficient_stock', 'unavailable']);
    expect(await h.stockOf(low)).toBe(1);
    expect((await api().get('/api/v1/cart').set(user.auth)).body.items).toHaveLength(2);
  });
});

describe('idempotency', () => {
  test('the same key again returns the same order and takes no second stock', async () => {
    const user = await h.directUser();
    const p = await product({ stock: 10 });
    await h.addToCart(user, p, 1);

    const key = `key-${uid()}-abc`;
    const first = await h.placeOrder(user, { key });
    const again = await h.placeOrder(user, { key });

    expect(first.status).toBe(201);
    expect(again.status).toBe(200);
    expect(again.headers['idempotent-replayed']).toBe('true');
    expect(again.body.id).toBe(first.body.id);
    expect(await h.stockOf(p)).toBe(9);
  });

  test('a double-click (3 parallel requests, one key) makes exactly one order', async () => {
    const user = await h.directUser();
    const p = await product({ stock: 10 });
    await h.addToCart(user, p, 1);

    const key = `key-${uid()}-abc`;
    const rs = await Promise.all([1, 2, 3].map(() => h.placeOrder(user, { key })));

    expect(sorted(rs.map((r) => r.status))).toEqual([200, 200, 201]);
    expect(new Set(rs.map((r) => r.body.id)).size).toBe(1);
    expect(await Order.countDocuments({ user: user.id })).toBe(1);
    expect(await h.stockOf(p)).toBe(9);
  });

  test('keys are per user', async () => {
    const a = await h.directUser();
    const b = await h.directUser();
    const p = await product({ stock: 10 });
    await h.addToCart(a, p, 1);
    await h.addToCart(b, p, 1);

    const key = `shared-${uid()}-abc`;
    expect((await h.placeOrder(a, { key })).status).toBe(201);
    expect((await h.placeOrder(b, { key })).status).toBe(201);
  });
});

describe('stock under pressure', () => {
  test('5 buyers, stock 2: exactly 2 orders, stock ends at 0 (never negative)', async () => {
    const scarce = await product({ stock: 2 });
    const buyers = [];
    for (let i = 0; i < 5; i++) {
      const u = await h.directUser();
      must(await h.addToCart(u, scarce, 1), 200);
      buyers.push(u);
    }

    const rs = await Promise.all(buyers.map((u) => h.placeOrder(u)));
    expect(sorted(rs.map((r) => r.status))).toEqual([201, 201, 409, 409, 409]);
    expect(await h.stockOf(scarce)).toBe(0);
    expect(await Order.countDocuments({ 'items.product': scarce.id })).toBe(2);
  });

  test("the loser's other items are rolled back (transaction)", async () => {
    const common = await product({ stock: 10 });
    const lastOne = await product({ stock: 1 });
    const buyers = [await h.directUser(), await h.directUser()];
    for (const u of buyers) {
      must(await h.addToCart(u, common, 1), 200);
      must(await h.addToCart(u, lastOne, 1), 200);
    }

    const rs = await Promise.all(buyers.map((u) => h.placeOrder(u)));
    expect(sorted(rs.map((r) => r.status))).toEqual([201, 409]);
    expect(await h.stockOf(lastOne)).toBe(0);
    expect(await h.stockOf(common)).toBe(9); // 8 nahi: haarne wale ka decrement wapas

    const loser = buyers[rs.findIndex((r) => r.status === 409)];
    expect((await api().get('/api/v1/cart').set(loser.auth)).body.items).toHaveLength(2);
  });
});

describe('cancel and status flow', () => {
  test('cancel restores stock exactly once, even with parallel cancels', async () => {
    const user = await h.directUser();
    const p = await product({ stock: 10 });
    const order = await h.orderFor(user, p, 2);
    expect(await h.stockOf(p)).toBe(8);

    const rs = await Promise.all([1, 2, 3].map(() => cancel(user, order)));
        expect(sorted(rs.map((r) => r.status))).toEqual([200, 409, 409]);
    expect(await h.stockOf(p)).toBe(10); // 12 ya 14 nahi
    expect((await cancel(user, order)).status).toBe(409);
  });

  test('pending cannot be shipped, admin cannot set "paid", the happy path works', async () => {
    const user = await h.directUser();
    const order = await h.orderFor(user, await product());

    expect((await adminStatus(order, 'shipped')).status).toBe(409);
    expect((await adminStatus(order, 'paid')).status).toBe(400);
    expect((await adminStatus(order, 'bogus')).status).toBe(400);

    await markPaid(order);
    expect((await adminStatus(order, 'shipped')).body.status).toBe('shipped');
    expect((await cancel(user, order)).status).toBe(409);       // shipped ke baad cancel nahi
    expect((await adminStatus(order, 'delivered')).body.status).toBe('delivered');
    expect((await adminStatus(order, 'delivered')).status).toBe(409);

    const saved = (await api().get(`/api/v1/orders/${order.id}`).set(user.auth)).body;
    expect(saved.statusHistory.map((s) => s.status)).toEqual(['pending_payment', 'shipped', 'delivered']);
  });
});

describe('who can see what', () => {
  test("another user cannot read or cancel someone's order; lists hold only your own", async () => {
    const a = await h.directUser();
    const b = await h.directUser();
    const order = await h.orderFor(a, await product());

    expect((await api().get(`/api/v1/orders/${order.id}`).set(b.auth)).status).toBe(404);
    expect((await cancel(b, order)).status).toBe(404);

    const list = await api().get('/api/v1/orders').set(b.auth);
    expect(list.body.items).toEqual([]);
    expect((await api().get('/api/v1/orders').set(a.auth)).body.pagination.total).toBe(1);
    expect((await api().get('/api/v1/orders/abc').set(a.auth)).status).toBe(400);
  });
});