import { beforeEach, describe, expect, it, vi } from 'vitest';
import { API_BASE, api, tokenStore } from '../lib/api';
import { json } from '../test/utils';

let fetchMock;
const lastCall = () => {
  const [url, init] = fetchMock.mock.calls.at(-1);
  return { url, init, body: init.body ? JSON.parse(init.body) : undefined };
};

beforeEach(() => {
  fetchMock = vi.fn(async () => json({})); // har call par NAYA Response
  vi.stubGlobal('fetch', fetchMock);
  tokenStore.set('tok');
});

describe('cart calls', () => {
  it('add, set, remove and clear use the right method, path and body', async () => {
    await api.addToCart('p1', 2);
    expect(lastCall()).toMatchObject({ url: `${API_BASE}/cart/items`, body: { productId: 'p1', quantity: 2 } });
    expect(lastCall().init.method).toBe('POST');

    await api.setCartQuantity('p1', 3);
    expect(lastCall().url).toBe(`${API_BASE}/cart/items/p1`);
    expect(lastCall().init.method).toBe('PATCH');
    expect(lastCall().body).toEqual({ quantity: 3 });

    await api.removeFromCart('p1');
    expect(lastCall().init.method).toBe('DELETE');

    await api.clearCart();
    expect(lastCall().url).toBe(`${API_BASE}/cart`);
    expect(lastCall().init.method).toBe('DELETE');
  });

  it('cart calls carry the token', async () => {
    await api.cart();
    expect(lastCall().init.headers.Authorization).toBe('Bearer tok');
  });
});

describe('orders and payments', () => {
  it('createOrder sends the Idempotency-Key header and only the address', async () => {
    const address = { fullName: 'Asha' };
    await api.createOrder(address, 'key-12345678');

    const { url, init, body } = lastCall();
    expect(url).toBe(`${API_BASE}/orders`);
    expect(init.method).toBe('POST');
    expect(init.headers['Idempotency-Key']).toBe('key-12345678');
    expect(init.headers.Authorization).toBe('Bearer tok');
    expect(body).toEqual({ shippingAddress: address });
  });

  it('cancelOrder and order encode the id', async () => {
    await api.cancelOrder('abc');
    expect(lastCall().url).toBe(`${API_BASE}/orders/abc/cancel`);
    expect(lastCall().init.method).toBe('POST');

    await api.order('a/b');
    expect(lastCall().url).toBe(`${API_BASE}/orders/a%2Fb`);
  });

  it('createPayment sends only the order id (never an amount)', async () => {
    await api.createPayment('o1');
    expect(lastCall().body).toEqual({ orderId: 'o1' });
  });

  it('verifyPayment forwards exactly the three Razorpay fields', async () => {
    await api.verifyPayment({
      razorpay_order_id: 'order_1',
      razorpay_payment_id: 'pay_1',
      razorpay_signature: 'sig',
      something_else: 'dropped',
    });
    expect(lastCall().body).toEqual({
      razorpay_order_id: 'order_1',
      razorpay_payment_id: 'pay_1',
      razorpay_signature: 'sig',
    });
  });
});