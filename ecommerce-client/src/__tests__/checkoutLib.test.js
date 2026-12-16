import { describe, expect, it } from 'vitest';
import { FREE_SHIPPING_ABOVE, emptyCart, maxQuantity, quantityInCart, shippingFor } from '../lib/cart';
import { createKeyKeeper, fingerprintOf } from '../lib/idempotency';
import {
  canCancel,
  canPay,
  formatCountdown,
  isExpired,
  itemsSummary,
  orderBanner,
  orderShortId,
  paymentInfo,
  readOrderFilters,
  statusInfo,
  toOrderApiParams,
} from '../lib/orders';
import { addressErrorsFrom, cleanAddress, validateAddress } from '../lib/validation';

const NOW = Date.parse('2026-12-11T10:00:00.000Z');
const order = (o = {}) => ({
  status: 'pending_payment',
  totalAmount: 79900,
  expiresAt: '2026-12-11T10:28:00.000Z',
  payment: { status: 'unpaid' },
  ...o,
});

describe('cart helpers', () => {
  it('maxQuantity is min(10, stock) and never negative', () => {
    expect(maxQuantity(25)).toBe(10);
    expect(maxQuantity(3)).toBe(3);
    expect(maxQuantity(0)).toBe(0);
    expect(maxQuantity(-4)).toBe(0);
    expect(maxQuantity(undefined)).toBe(0);
  });

  it('shipping is free exactly at the threshold', () => {
    expect(shippingFor(FREE_SHIPPING_ABOVE)).toBe(0);
    expect(shippingFor(FREE_SHIPPING_ABOVE - 1)).toBe(4900);
  });

  it('quantityInCart and emptyCart', () => {
    const cart = { items: [{ productId: 'a', quantity: 3 }] };
    expect(quantityInCart(cart, 'a')).toBe(3);
    expect(quantityInCart(cart, 'b')).toBe(0);
    expect(quantityInCart(undefined, 'a')).toBe(0);
    expect(emptyCart()).not.toBe(emptyCart()); // har baar naya object
  });
});

describe('order helpers', () => {
  it('statusInfo and paymentInfo know every state and survive unknown ones', () => {
    expect(statusInfo('pending_payment')).toEqual({ label: 'Awaiting payment', tone: 'warn' });
    expect(statusInfo('delivered').tone).toBe('ok');
    expect(statusInfo('weird')).toEqual({ label: 'weird', tone: 'info' });
    expect(paymentInfo('refund_failed').label).toBe('Refund delayed');
  });

  it('orderShortId is the last 8 characters, upper-case', () => {
    expect(orderShortId('65f1a2b3c4d5e6f7a8b9c0d1')).toBe('A8B9C0D1');
    expect(orderShortId(undefined)).toBe('');
  });

  it('expiry, canPay and canCancel', () => {
    expect(isExpired(order(), NOW)).toBe(false);
    expect(isExpired(order(), NOW + 29 * 60000)).toBe(true);
    expect(isExpired({ status: 'pending_payment' }, NOW)).toBe(false); // expiresAt nahi

    expect(canPay(order(), NOW)).toBe(true);
    expect(canPay(order(), NOW + 29 * 60000)).toBe(false);
    expect(canPay(order({ status: 'paid' }), NOW)).toBe(false);

    expect(canCancel(order())).toBe(true);
    expect(canCancel(order({ status: 'paid' }))).toBe(true);
    expect(canCancel(order({ status: 'shipped' }))).toBe(false);
    expect(canCancel(order({ status: 'cancelled' }))).toBe(false);
  });

  it.each([
    [0, '0:00'],
    [-5, '0:00'],
    [NaN, '0:00'],
    [59_000, '0:59'],
    [1_723_000, '28:43'],
    [3_723_000, '1:02:03'],
  ])('formatCountdown(%i) = %s', (ms, expected) => {
    expect(formatCountdown(ms)).toBe(expected);
  });

  it('itemsSummary', () => {
    expect(itemsSummary({ items: [{ name: 'Mouse' }] })).toBe('Mouse');
    expect(itemsSummary({ items: [{ name: 'Mouse' }, { name: 'A' }, { name: 'B' }] })).toBe('Mouse + 2 more');
    expect(itemsSummary({ items: [] })).toBe('');
  });
});

describe('orderBanner', () => {
  it('pending: shows the countdown', () => {
    const b = orderBanner(order(), { now: NOW });
    expect(b).toMatchObject({ tone: 'warn', title: 'Payment pending' });
    expect(b.text).toContain('28:00');
  });

  it('confirming beats everything else while pending', () => {
    expect(orderBanner(order(), { now: NOW, confirming: true }).title).toBe('Confirming your payment…');
  });

  it('pending but past expiry', () => {
    expect(orderBanner(order(), { now: NOW + 29 * 60000 }).title).toBe('This order has expired');
  });

  it('paid, shipped, delivered', () => {
    expect(orderBanner(order({ status: 'paid' })).title).toBe('Payment received');
    expect(orderBanner(order({ status: 'shipped' })).title).toBe('Your order is on its way');
    expect(orderBanner(order({ status: 'delivered' })).title).toBe('Delivered');
  });

  it('cancelled orders explain what happened to the money', () => {
    const cancelled = (p) => orderBanner(order({ status: 'cancelled', payment: { status: p } }));

    expect(cancelled('refunded').text).toContain('₹799');
    expect(cancelled('refund_pending').title).toBe('Refund in progress');
    expect(cancelled('refund_failed').title).toBe('Refund delayed');
    expect(cancelled('unpaid').text).toMatch(/refunded automatically/);
  });
});

describe('order filters', () => {
  it('reads page and status safely', () => {
    expect(readOrderFilters(new URLSearchParams())).toEqual({ page: 1, status: '' });
    expect(readOrderFilters(new URLSearchParams('page=3&status=paid'))).toEqual({ page: 3, status: 'paid' });
    expect(readOrderFilters(new URLSearchParams('page=abc&status=hacked'))).toEqual({ page: 1, status: '' });
  });

  it('builds API params', () => {
    expect(Object.fromEntries(toOrderApiParams({ page: 2, status: 'paid' }))).toEqual({
      status: 'paid',
      page: '2',
      limit: '10',
    });
    expect(Object.fromEntries(toOrderApiParams({ page: 1, status: '' }))).toEqual({ page: '1', limit: '10' });
  });
});

describe('idempotency key keeper', () => {
  const counting = () => {
    let n = 0;
    return createKeyKeeper(() => `key-${++n}`);
  };

  it('keeps the key for the same request', () => {
    const k = counting();
    expect(k.keyFor('a')).toBe('key-1');
    expect(k.keyFor('a')).toBe('key-1');
  });

  it('makes a new key when the request changes', () => {
    const k = counting();
    k.keyFor('a');
    expect(k.keyFor('b')).toBe('key-2');
    expect(k.keyFor('a')).toBe('key-3'); // purani key wapas nahi aati
  });

  it('reset() starts a fresh key', () => {
    const k = counting();
    k.keyFor('a');
    k.reset();
    expect(k.keyFor('a')).toBe('key-2');
  });

  it('the default keys are valid for the backend rule (8-100 safe characters)', () => {
    expect(createKeyKeeper().keyFor('x')).toMatch(/^[A-Za-z0-9_-]{8,100}$/);
  });

  it('fingerprint ignores key order but not values', () => {
    expect(fingerprintOf({ b: '2', a: '1' })).toBe(fingerprintOf({ a: '1', b: '2' }));
    expect(fingerprintOf({ a: '1' })).not.toBe(fingerprintOf({ a: '2' }));
  });
});

describe('address validation', () => {
  const good = {
    fullName: 'Asha Verma',
    phone: '9876543210',
    line1: '12 MG Road',
    line2: '',
    city: 'Pune',
    state: 'Maharashtra',
    postalCode: '411001',
  };

  it('accepts a good address', () => {
    expect(validateAddress(good)).toEqual({});
  });

  it('reports every bad field', () => {
    const errors = validateAddress({ fullName: ' ', phone: '12345', line1: 'ab', line2: '', city: '', state: '', postalCode: '01' });
    expect(Object.keys(errors).sort()).toEqual(['city', 'fullName', 'line1', 'phone', 'postalCode', 'state']);
  });

  it.each([['5876543210'], ['98765432101'], ['98765 43210']])('rejects phone %s', (phone) => {
    expect(validateAddress({ ...good, phone }).phone).toBeDefined();
  });

  it('PIN code cannot start with 0 and must be 6 digits', () => {
    expect(validateAddress({ ...good, postalCode: '011001' }).postalCode).toBeDefined();
    expect(validateAddress({ ...good, postalCode: '4110011' }).postalCode).toBeDefined();
  });

  it('cleanAddress trims and keeps only address fields', () => {
    expect(cleanAddress({ ...good, fullName: '  Asha  ', extra: 'x' })).toEqual({ ...good, fullName: 'Asha' });
  });

  it('maps server errors to fields and ignores the rest', () => {
    const error = {
      details: [
        { field: 'shippingAddress.phone', message: 'bad phone' },
        { field: 'shippingAddress.unknown', message: 'x' },
        { field: 'items', message: 'y' },
      ],
    };
    expect(addressErrorsFrom(error)).toEqual({ phone: 'bad phone' });
    expect(addressErrorsFrom(null)).toEqual({});
  });
});