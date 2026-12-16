import { afterEach, describe, expect, it, vi } from 'vitest';

const fresh = async () => {
  vi.resetModules();
  return import('../lib/razorpay');
};
const scripts = () => document.head.querySelectorAll('script[src*="checkout.razorpay.com"]');

afterEach(() => {
  delete window.Razorpay;
  document.head.innerHTML = '';
});

describe('loadRazorpay', () => {
  it('resolves at once when Razorpay is already on the page', async () => {
    class Existing {}
    window.Razorpay = Existing;
    const { loadRazorpay } = await fresh();

    await expect(loadRazorpay()).resolves.toBe(Existing);
    expect(scripts()).toHaveLength(0);
  });

  it('adds the script once, even when called twice, and resolves on load', async () => {
    const { loadRazorpay } = await fresh();
    const a = loadRazorpay();
    const b = loadRazorpay();
    expect(scripts()).toHaveLength(1);

    class Loaded {}
    window.Razorpay = Loaded;
    scripts()[0].dispatchEvent(new Event('load'));

    await expect(a).resolves.toBe(Loaded);
    await expect(b).resolves.toBe(Loaded);
  });

  it('a load error rejects with a helpful message and the next call tries again', async () => {
    const { loadRazorpay } = await fresh();
    const first = loadRazorpay();
    scripts()[0].dispatchEvent(new Event('error'));

    await expect(first).rejects.toThrow(/payment window/);
    expect(scripts()).toHaveLength(0); // kharab script hata di

    loadRazorpay().catch(() => {});
    expect(scripts()).toHaveLength(1); // nayi koshish
  });

  it('a script that loads but defines nothing is treated as a failure', async () => {
    const { loadRazorpay } = await fresh();
    const p = loadRazorpay();
    scripts()[0].dispatchEvent(new Event('load'));
    await expect(p).rejects.toThrow(/payment window/);
  });
});

describe('buildCheckoutOptions and openCheckout', () => {
  it('uses the amount, key and order id that the server gave', async () => {
    const { buildCheckoutOptions } = await fresh();
    const onSuccess = vi.fn();
    const onDismiss = vi.fn();

    const options = buildCheckoutOptions({
      session: { orderId: '65f1a2b3c4d5e6f7a8b9c0d1', razorpayOrderId: 'order_abc', amount: 79900, currency: 'INR', keyId: 'rzp_test_k' },
      user: { name: 'Asha', email: 'asha@example.com' },
      onSuccess,
      onDismiss,
    });

    expect(options).toMatchObject({
      key: 'rzp_test_k',
      amount: 79900,
      currency: 'INR',
      order_id: 'order_abc',
      description: 'Order #A8B9C0D1',
      prefill: { name: 'Asha', email: 'asha@example.com' },
      handler: onSuccess,
    });
    expect(options.modal).toMatchObject({ ondismiss: onDismiss, confirm_close: true });
  });

  it('openCheckout opens the popup and reports a failed attempt without closing it', async () => {
    const { openCheckout } = await fresh();
    const listeners = {};
    const open = vi.fn();

    class Fake {
      constructor(options) {
        this.options = options;
      }
      on(event, fn) {
        listeners[event] = fn;
      }
      open() {
        open();
      }
    }

    const onFailed = vi.fn();
    const instance = openCheckout(Fake, { key: 'k' }, onFailed);

    expect(open).toHaveBeenCalledTimes(1);
    expect(instance.options).toEqual({ key: 'k' });

    listeners['payment.failed']({ error: { description: 'Card declined' } });
    expect(onFailed).toHaveBeenCalledWith({ description: 'Card declined' });
  });
});