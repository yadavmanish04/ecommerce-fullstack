const crypto = require('crypto');
const { connect, disconnect } = require('./helpers/db');
const h = require('./helpers/api');
const { api, uid, sorted } = h;
const Order = require('../src/models/Order');
const orderService = require('../src/services/order.service');
const { keySecret, webhookSecret } = require('../src/config/razorpay');

let admin, category;

beforeAll(async () => {
  await connect();
  admin = await h.makeAdmin();
  category = await h.createCategory(admin);
});
afterAll(disconnect);

const hmac = (secret, data) => crypto.createHmac('sha256', secret).update(data).digest('hex');
const payId = (prefix = '') => `pay_${prefix}${uid()}`;
const product = (opts) => h.createProduct(admin, category, opts);
const getOrder = (order) => Order.findById(order.id).lean();
const cancel = (user, order) => api().post(`/api/v1/orders/${order.id}/cancel`).set(user.auth);

const startPayment = (user, order) =>
  api().post('/api/v1/payments/create').set(user.auth).send({ orderId: order.id });

const verifyBody = (rz, pid) => ({
  razorpay_order_id: rz,
  razorpay_payment_id: pid,
  razorpay_signature: hmac(keySecret, `${rz}|${pid}`),
});
const verify = (user, body) => api().post('/api/v1/payments/verify').set(user.auth).send(body);

const captured = (rz, pid, amount) => ({
  event: 'payment.captured',
  payload: { payment: { entity: { id: pid, order_id: rz, amount, status: 'captured' } } },
});

// signature: undefined = sahi signature, null = header hi nahi, string = wahi
function webhook(payload, { signature, raw } = {}) {
  const text = raw ?? JSON.stringify(payload);
  const req = api().post('/api/v1/payments/webhook').set('Content-Type', 'application/json');
  if (signature !== null) req.set('X-Razorpay-Signature', signature ?? hmac(webhookSecret, text));
  return req.send(text);
}

// Order banao, payment shuru karo, webhook se paid karo
async function paidOrder(user, p, paymentId = payId()) {
  const order = await h.orderFor(user, p, 1);
  const rz = (await startPayment(user, order)).body.razorpayOrderId;
  await webhook(captured(rz, paymentId, order.totalAmount));
  return { order, rz, paymentId };
}

describe('creating a payment', () => {
  test('amount comes from the server and the same razorpay order is reused', async () => {
    const user = await h.directUser();
    const order = await h.orderFor(user, await product({ price: 1000 }));

    const res = await api()
      .post('/api/v1/payments/create')
      .set(user.auth)
      .send({ orderId: order.id, amount: 1, currency: 'USD' });

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ amount: order.totalAmount, currency: 'INR' });
    expect(res.body.razorpayOrderId).toMatch(/^order_mock_/);
    expect(res.body.keyId).toBeDefined();

    const again = await startPayment(user, order);
    expect(again.body.razorpayOrderId).toBe(res.body.razorpayOrderId);
  });

  test('3 parallel creates all end up with the one id stored in the database', async () => {
    const user = await h.directUser();
    const order = await h.orderFor(user, await product());

    const rs = await Promise.all([1, 2, 3].map(() => startPayment(user, order)));
    expect(rs.every((r) => r.status === 200)).toBe(true);
    expect(new Set(rs.map((r) => r.body.razorpayOrderId)).size).toBe(1);
    expect((await getOrder(order)).payment.razorpayOrderId).toBe(rs[0].body.razorpayOrderId);
  });

  test("another user cannot pay your order; bad ids and missing token are rejected", async () => {
    const owner = await h.directUser();
    const stranger = await h.directUser();
    const order = await h.orderFor(owner, await product());

    expect((await startPayment(stranger, order)).status).toBe(404);
    expect((await api().post('/api/v1/payments/create').set(owner.auth).send({ orderId: 'abc' })).status).toBe(400);
    expect((await api().post('/api/v1/payments/create').send({ orderId: order.id })).status).toBe(401);
  });
});

describe('verify (browser ke baad)', () => {
  test('wrong, forged and foreign signatures never mark an order paid', async () => {
    const user = await h.directUser();
    const order = await h.orderFor(user, await product());
    const rz = (await startPayment(user, order)).body.razorpayOrderId;
    const pid = payId();

    const wrongSig = await verify(user, { ...verifyBody(rz, pid), razorpay_signature: 'a'.repeat(64) });
    const otherPayment = await verify(user, { ...verifyBody(rz, pid), razorpay_payment_id: payId() });
    const wrongSecret = await verify(user, {
      ...verifyBody(rz, pid),
      razorpay_signature: hmac('some-other-secret', `${rz}|${pid}`),
    });

    expect([wrongSig.status, otherPayment.status, wrongSecret.status]).toEqual([400, 400, 400]);
    expect((await getOrder(order)).status).toBe('pending_payment');
  });

  test("a valid signature does not help another user (404)", async () => {
    const owner = await h.directUser();
    const stranger = await h.directUser();
    const order = await h.orderFor(owner, await product());
    const rz = (await startPayment(owner, order)).body.razorpayOrderId;

    expect((await verify(stranger, verifyBody(rz, payId()))).status).toBe(404);
  });

  test('a valid signature marks the order paid, and verifying again changes nothing', async () => {
    const user = await h.directUser();
    const order = await h.orderFor(user, await product());
    const rz = (await startPayment(user, order)).body.razorpayOrderId;
    const body = verifyBody(rz, payId());

    const res = await verify(user, body);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ status: 'paid' });
    expect(res.body.payment).toMatchObject({ status: 'paid', razorpayPaymentId: body.razorpay_payment_id });
    expect(res.body.statusHistory.map((s) => s.status)).toEqual(['pending_payment', 'paid']);

    const again = await verify(user, body);
    expect(again.status).toBe(200);
    expect(again.body.statusHistory).toHaveLength(2);

    expect((await startPayment(user, order)).status).toBe(409); // paid order dobara pay nahi
  });
});

describe('webhook (Razorpay seedha server ko)', () => {
  test('no signature, wrong signature, invalid JSON and a tampered body are all 400', async () => {
    const user = await h.directUser();
    const order = await h.orderFor(user, await product());
    const rz = (await startPayment(user, order)).body.razorpayOrderId;
    const pid = payId();
    const body = captured(rz, pid, order.totalAmount);
    const text = JSON.stringify(body);

    expect((await webhook(body, { signature: null })).status).toBe(400);
    expect((await webhook(body, { signature: 'a'.repeat(64) })).status).toBe(400);
    expect((await webhook(null, { raw: 'not json' })).status).toBe(400);
    // Sign ek body par, bheja doosri: payment id badal di
    const tampered = await webhook(null, { raw: text.replace(pid, 'pay_attacker1234'), signature: hmac(webhookSecret, text) });
    expect(tampered.status).toBe(400);

    expect((await getOrder(order)).status).toBe('pending_payment');
  });

  test('payment.captured marks the order paid, and the same event twice is harmless', async () => {
    const user = await h.directUser();
    const order = await h.orderFor(user, await product());
    const rz = (await startPayment(user, order)).body.razorpayOrderId;
    const event = captured(rz, payId(), order.totalAmount);

    expect((await webhook(event)).status).toBe(200);
    expect((await webhook(event)).status).toBe(200);

    const saved = await getOrder(order);
    expect(saved.status).toBe('paid');
    expect(saved.statusHistory.filter((s) => s.status === 'paid')).toHaveLength(1);
  });

    test('wrong amount, unknown order and other event types are acknowledged but change nothing', async () => {
    const errorLog = jest.spyOn(console, 'error').mockImplementation(() => {}); // test jaan-boojh ke error paida karta hai
    const user = await h.directUser();
    const order = await h.orderFor(user, await product());
    const rz = (await startPayment(user, order)).body.razorpayOrderId;

    expect((await webhook(captured(rz, payId(), 1))).status).toBe(200);
    expect((await webhook(captured('order_unknown999', payId(), 100))).status).toBe(200);
    expect((await webhook({ event: 'payment.failed', payload: {} })).status).toBe(200);
    expect((await webhook({ event: 'something.else', payload: {} })).status).toBe(200);

    expect((await getOrder(order)).status).toBe('pending_payment');
    // Galat amount par server ne log zaroor likha (aise hi koi nakli payment pakda jata hai)
    expect(errorLog).toHaveBeenCalledWith(expect.stringMatching(/Amount mismatch on order/));
  });

  test('verify and webhook arriving together: paid once, with one history entry', async () => {
    const user = await h.directUser();
    const order = await h.orderFor(user, await product());
    const rz = (await startPayment(user, order)).body.razorpayOrderId;
    const pid = payId();

    const [v, w] = await Promise.all([
      verify(user, verifyBody(rz, pid)),
      webhook(captured(rz, pid, order.totalAmount)),
    ]);
    expect([v.status, w.status]).toEqual([200, 200]);

    const saved = await getOrder(order);
    expect(saved.status).toBe('paid');
    expect(saved.statusHistory.filter((s) => s.status === 'paid')).toHaveLength(1);
  });
});

describe('cancel, late payment and refunds', () => {
  test('cancelling a paid order refunds it and restores the stock', async () => {
    const user = await h.directUser();
    const p = await product({ stock: 10 });
    const { order } = await paidOrder(user, p);
    expect(await h.stockOf(p)).toBe(9);

    const res = await cancel(user, order);
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('cancelled');
    expect(res.body.payment.status).toBe('refunded');
    expect(res.body.payment.refundId).toMatch(/^rfnd_mock_/);
    expect(await h.stockOf(p)).toBe(10);
  });

  test('3 parallel cancels of a paid order: one wins, refund and stock happen once', async () => {
    const user = await h.directUser();
    const p = await product({ stock: 10 });
    const { order } = await paidOrder(user, p);

    const rs = await Promise.all([1, 2, 3].map(() => cancel(user, order)));
    expect(sorted(rs.map((r) => r.status))).toEqual([200, 409, 409]);
    expect((await getOrder(order)).payment.status).toBe('refunded');
    expect(await h.stockOf(p)).toBe(10);
  });

  test('a payment that arrives AFTER the cancel is refunded automatically', async () => {
    const user = await h.directUser();
    const p = await product({ stock: 10 });
    const order = await h.orderFor(user, p);
    const rz = (await startPayment(user, order)).body.razorpayOrderId;
    await cancel(user, order);
    const stockAfterCancel = await h.stockOf(p);

    const event = captured(rz, payId(), order.totalAmount);
    expect((await webhook(event)).status).toBe(200);
    expect((await webhook(event)).status).toBe(200); // retry: refund dobara nahi

    const saved = await getOrder(order);
    expect(saved.status).toBe('cancelled');
    expect(saved.payment.status).toBe('refunded');
    expect(saved.payment.refundId).toMatch(/^rfnd_mock_/);
    expect(await h.stockOf(p)).toBe(stockAfterCancel);
  });

  test('verify on a cancelled order is a 409 and the money is refunded', async () => {
    const user = await h.directUser();
    const order = await h.orderFor(user, await product());
    const rz = (await startPayment(user, order)).body.razorpayOrderId;
    await cancel(user, order);

    const res = await verify(user, verifyBody(rz, payId()));
    expect(res.status).toBe(409);
    expect(res.body.error).toMatch(/refund/i);
    expect((await getOrder(order)).payment.status).toBe('refunded');
  });

  test('if the gateway refund fails the cancel still succeeds, and an admin can retry', async () => {
    const errorLog = jest.spyOn(console, 'error').mockImplementation(() => {}); // refund jaan-boojh ke fail hota hai
    const user = await h.directUser();
    const p = await product({ stock: 10 });
    const { order } = await paidOrder(user, p, payId('refundfail_')); // mock: is id par refund fail

    const res = await cancel(user, order);
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('cancelled');
    expect(res.body.payment.status).toBe('refund_failed');
    expect(await h.stockOf(p)).toBe(10);

    const retryUrl = `/api/v1/admin/orders/${order.id}/refund/retry`;
    expect((await api().post(retryUrl).set(admin.auth)).body.payment.status).toBe('refund_failed');

    await Order.updateOne({ _id: order.id }, { $set: { 'payment.razorpayPaymentId': payId() } }); // masla theek
    const fixed = await api().post(retryUrl).set(admin.auth);
    expect(fixed.body.payment.status).toBe('refunded');

    expect((await api().post(retryUrl).set(admin.auth)).status).toBe(409);
    expect((await api().post(`/api/v1/admin/orders/${h.ZERO_ID}/refund/retry`).set(admin.auth)).status).toBe(404);

    // Dono failed koshishon (cancel par aur pehli retry par) ka log likha gaya
    expect(errorLog).toHaveBeenCalledTimes(2);
    expect(errorLog).toHaveBeenCalledWith(expect.stringMatching(/Refund failed for order/), 'Mock refund failure');
  });

  test('refund webhooks update the payment status', async () => {
    const user = await h.directUser();
    const { order, paymentId } = await paidOrder(user, await product());
    await Order.updateOne({ _id: order.id }, { $set: { status: 'cancelled', 'payment.status': 'refund_pending' } });

    const refundEvent = (type, id = 'rfnd_test1') => ({
      event: type,
      payload: { refund: { entity: { id, payment_id: paymentId } } },
    });

    await webhook(refundEvent('refund.failed'));
    expect((await getOrder(order)).payment.status).toBe('refund_failed');

    await webhook(refundEvent('refund.processed', 'rfnd_real1'));
    const saved = await getOrder(order);
    expect(saved.payment).toMatchObject({ status: 'refunded', refundId: 'rfnd_real1' });
  });
});

describe('expiry', () => {
  test('an expired order cannot be paid, and the job cancels it and restores stock', async () => {
    const user = await h.directUser();
    const p = await product({ stock: 10 });
    const order = await h.orderFor(user, p);
    await Order.updateOne({ _id: order.id }, { $set: { expiresAt: new Date(Date.now() - 60000) } });

    const pay = await startPayment(user, order);
    expect(pay.status).toBe(409);
    expect(pay.body.error).toMatch(/expired/i);

    await orderService.expireStaleOrders(100);
    const saved = await getOrder(order);
    expect(saved.status).toBe('cancelled');
    expect(saved.statusHistory.at(-1).by).toBeNull(); // system ne kiya
    expect(await h.stockOf(p)).toBe(10);
  });

  test('the job never touches a paid order', async () => {
    const user = await h.directUser();
    const { order } = await paidOrder(user, await product());
    await Order.updateOne({ _id: order.id }, { $set: { expiresAt: new Date(Date.now() - 60000) } });

    await orderService.expireStaleOrders(100);
    expect((await getOrder(order)).status).toBe('paid');
  });
});