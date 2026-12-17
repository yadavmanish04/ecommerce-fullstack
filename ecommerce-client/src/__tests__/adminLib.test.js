import { describe, expect, it } from 'vitest';
import {
  actorLabel,
  adminActions,
  buildPatch,
  canRetryRefund,
  categoryIdOf,
  customerOf,
  paiseToInput,
  readAdminProductFilters,
  refundNote,
  rupeesToPaise,
  toAdminOrderApiParams,
  toAdminProductApiParams,
  toFormValues,
  toPayload,
  validateCategory,
  validateImageSelection,
  validateProductForm,
} from '../lib/admin';

const CAT = 'a'.repeat(24);
const read = (q = '') => readAdminProductFilters(new URLSearchParams(q));
const fileOf = (name, type = 'image/png', size = 1000) => ({ name, type, size });

describe('rupeesToPaise (no float errors)', () => {
  it.each([
    ['499', 49900],
    ['499.5', 49950],
    ['499.50', 49950],
    ['19.99', 1999],
    ['1.15', 115],
    ['0.01', 1],
    ['0.1', 10],
    [' 12 ', 1200],
    ['1000000', 100000000],
  ])('%s becomes %i paise', (text, paise) => {
    expect(rupeesToPaise(text)).toBe(paise);
  });

  it.each(['', '0', '0.00', 'abc', '-5', '1.234', '1,000', '1e3', '.5', '5.', '1000000.01', '1000000000'])(
    'rejects "%s"',
    (text) => {
      expect(rupeesToPaise(text)).toBeNull();
    }
  );

  it('survives garbage types', () => {
    expect(rupeesToPaise(undefined)).toBeNull();
    expect(rupeesToPaise(null)).toBeNull();
  });

  it('paiseToInput and back is lossless', () => {
    expect(paiseToInput(49900)).toBe('499');
    expect(paiseToInput(49950)).toBe('499.50');
    expect(paiseToInput(1)).toBe('0.01');
    expect(paiseToInput(undefined)).toBe('');
    expect(paiseToInput(12.5)).toBe('');
    for (const p of [1, 99, 100, 101, 1999, 49950, 100000000]) {
      expect(rupeesToPaise(paiseToInput(p))).toBe(p);
    }
  });
});

describe('product form', () => {
  const product = {
    name: 'Mouse',
    description: 'Nice',
    price: 49950,
    stock: 7,
    category: { id: CAT, name: 'Tech', slug: 'tech' },
    isActive: true,
  };
  const good = { name: 'Mouse', description: '', price: '499', stock: '7', category: CAT, isActive: true };

  it('categoryIdOf copes with every shape the API can send', () => {
    expect(categoryIdOf({ category: { id: 'x' } })).toBe('x');
    expect(categoryIdOf({ category: { _id: 'y' } })).toBe('y');
    expect(categoryIdOf({ category: 'z' })).toBe('z');
    expect(categoryIdOf({})).toBe('');
  });

  it('toFormValues turns a product into text for the inputs', () => {
    expect(toFormValues(product)).toEqual({
      name: 'Mouse', description: 'Nice', price: '499.50', stock: '7', category: CAT, isActive: true,
    });
    expect(toFormValues({ ...product, isActive: false }).isActive).toBe(false);
  });

  it('accepts a good form', () => {
    expect(validateProductForm(good)).toEqual({});
    expect(validateProductForm({ ...good, stock: '0' })).toEqual({});
    expect(validateProductForm({ ...good, stock: '1000000' })).toEqual({});
  });

  it.each([
    ['name', { name: ' ' }],
    ['name', { name: 'x'.repeat(121) }],
    ['price', { price: '' }],
    ['price', { price: '12.345' }],
    ['stock', { stock: '-1' }],
    ['stock', { stock: '1.5' }],
    ['stock', { stock: 'abc' }],
    ['stock', { stock: '1000001' }],
    ['category', { category: '' }],
    ['category', { category: 'abc' }],
    ['description', { description: 'x'.repeat(5001) }],
  ])('rejects a bad %s', (field, change) => {
    expect(validateProductForm({ ...good, ...change })[field]).toBeDefined();
  });

  it('toPayload trims and converts to the types the API wants', () => {
    expect(toPayload({ ...good, name: '  Mouse ', price: '499.50', stock: ' 7 ' })).toEqual({
      name: 'Mouse', description: '', price: 49950, stock: 7, category: CAT, isActive: true,
    });
  });
});

describe('buildPatch (only what really changed)', () => {
  const initial = { name: 'Mouse', description: 'Nice', price: '499.50', stock: '7', category: CAT, isActive: true };

  it('is empty when nothing changed, even if only spaces differ', () => {
    expect(buildPatch(initial, { ...initial })).toEqual({});
    expect(buildPatch(initial, { ...initial, name: 'Mouse  ', price: '499.5' })).toEqual({});
  });

  it('contains only the changed fields (a changed price does not drag the stock along)', () => {
    expect(buildPatch(initial, { ...initial, price: '500' })).toEqual({ price: 50000 });
    expect(buildPatch(initial, { ...initial, stock: '3', isActive: false })).toEqual({ stock: 3, isActive: false });
    expect(buildPatch(initial, { ...initial, name: 'Mouse Pro', description: '' })).toEqual({ name: 'Mouse Pro', description: '' });
    expect(buildPatch(initial, { ...initial, category: 'b'.repeat(24) })).toEqual({ category: 'b'.repeat(24) });
  });
});

describe('category and image checks', () => {
  it('validateCategory', () => {
    expect(validateCategory({ name: 'Books', description: '' })).toEqual({});
    expect(validateCategory({ name: 'a', description: '' }).name).toBeDefined();
    expect(validateCategory({ name: 'x'.repeat(51), description: '' }).name).toBeDefined();
    expect(validateCategory({ name: 'Books', description: 'x'.repeat(301) }).description).toBeDefined();
  });

  it('validateImageSelection: accepts good files, including exactly 5 MB', () => {
    expect(validateImageSelection([fileOf('a.png'), fileOf('b.jpg', 'image/jpeg'), fileOf('c.webp', 'image/webp', 5 * 1024 * 1024)])).toBeNull();
  });

  it.each([
    [[], 0, 'Choose at least one image'],
    [undefined, 0, 'Choose at least one image'],
    [Array.from({ length: 6 }, (_, i) => fileOf(`${i}.png`)), 0, 'at most 5 images'],
    [[fileOf('a.png')], 8, 'maximum of 8 images'],
    [[fileOf('a.png'), fileOf('b.png'), fileOf('c.png')], 6, 'only 2 more images'],
    [[fileOf('a.png'), fileOf('b.png')], 7, 'only 1 more image '],
    [[fileOf('doc.pdf', 'application/pdf')], 0, '"doc.pdf" is not a JPEG, PNG or WebP image'],
    [[fileOf('empty.png', 'image/png', 0)], 0, '"empty.png" is empty'],
    [[fileOf('big.png', 'image/png', 5 * 1024 * 1024 + 1)], 0, '"big.png" is larger than 5 MB'],
  ])('rejects case %#', (files, existing, expected) => {
    expect(validateImageSelection(files, existing)).toContain(expected.trim());
  });
});

describe('order actions', () => {
  const labels = (status) => adminActions({ status }).map((a) => a.status);

  it('follows the backend state machine', () => {
    expect(labels('pending_payment')).toEqual(['cancelled']);
    expect(labels('paid')).toEqual(['shipped', 'cancelled']);
    expect(labels('shipped')).toEqual(['delivered']);
    expect(labels('delivered')).toEqual([]);
    expect(labels('cancelled')).toEqual([]);
    expect(adminActions(undefined)).toEqual([]);
  });

  it('never offers "paid" (only the payment system may set it)', () => {
    for (const s of ['pending_payment', 'paid', 'shipped', 'delivered', 'cancelled']) {
      expect(labels(s)).not.toContain('paid');
    }
  });

  it('destructive actions ask for confirmation', () => {
    expect(adminActions({ status: 'paid' }).find((a) => a.status === 'cancelled')).toMatchObject({
      label: 'Cancel and refund',
      confirmLabel: 'Yes, cancel and refund',
    });
    expect(adminActions({ status: 'paid' }).find((a) => a.status === 'shipped').confirm).toBeUndefined();
  });

  it('canRetryRefund, actorLabel and customerOf', () => {
    expect(canRetryRefund({ payment: { status: 'refund_failed' } })).toBe(true);
    expect(canRetryRefund({ payment: { status: 'refunded' } })).toBe(false);

    expect(actorLabel(null, 'c1')).toBe('automatic');
    expect(actorLabel(undefined, 'c1')).toBe('automatic');
    expect(actorLabel('c1', 'c1')).toBe('customer');
    expect(actorLabel('a1', 'c1')).toBe('staff');

    expect(customerOf({ user: { name: 'A' } })).toEqual({ name: 'A' });
    expect(customerOf({ user: 'u1' })).toBeNull();
    expect(customerOf({ user: null })).toBeNull();
    expect(customerOf(undefined)).toBeNull();
  });

  it('refundNote explains each refund state', () => {
    const o = (status, extra = {}) => ({ totalAmount: 79900, payment: { status, ...extra } });
    expect(refundNote(o('refund_pending'))).toMatchObject({ tone: 'info' });
    expect(refundNote(o('refund_failed'))).toMatchObject({ tone: 'warn' });
    expect(refundNote(o('refunded', { refundedAt: '2026-12-11T10:00:00Z' }))).toMatchObject({ tone: 'ok' });
    expect(refundNote(o('refunded')).text).toContain('₹799');
    expect(refundNote(o('paid'))).toBeNull();
    expect(refundNote(o('unpaid'))).toBeNull();
  });
});

describe('admin list filters', () => {
  it('defaults', () => {
    expect(read()).toEqual({ search: '', category: '', status: 'all', sort: 'newest', page: 1 });
  });

  it('reads valid values', () => {
    expect(read('search=mouse&category=books&status=inactive&sort=stock_asc&page=3')).toEqual({
      search: 'mouse', category: 'books', status: 'inactive', sort: 'stock_asc', page: 3,
    });
  });

  it('ignores nonsense in the URL', () => {
    expect(read('status=hacked&sort=bogus&page=abc')).toMatchObject({ status: 'all', sort: 'newest', page: 1 });
    expect(read({ page: '0' }).page).toBe(1);
    expect(read({ search: 'x'.repeat(150) }).search).toHaveLength(100);
  });

  it('builds API params', () => {
    expect(Object.fromEntries(toAdminProductApiParams(read()))).toEqual({ status: 'all', sort: 'newest', page: '1', limit: '20' });
    expect(Object.fromEntries(toAdminProductApiParams(read('search=a&category=b&page=2')))).toMatchObject({ search: 'a', category: 'b', page: '2' });
    expect(Object.fromEntries(toAdminOrderApiParams({ page: 2, status: 'paid' }))).toEqual({ status: 'paid', page: '2', limit: '20' });
    expect(Object.fromEntries(toAdminOrderApiParams({ page: 1, status: '' }))).toEqual({ page: '1', limit: '20' });
  });
});