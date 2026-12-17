import { json, makeOrder, USER } from './utils';

export const ADMIN = { ...USER, id: 'a1', name: 'Boss Admin', email: 'boss@example.com', role: 'admin' };
export const CAT_BOOKS = { id: 'b'.repeat(24), name: 'Books', slug: 'books', description: 'Read more' };
export const CAT_TECH = { id: 'c'.repeat(24), name: 'Electronics', slug: 'electronics', description: '' };

// mockServer ka default /auth/me normal user deta hai: admin ke liye ye override
export const adminSession = (handlers = {}) => ({ 'GET /auth/me': () => json({ user: ADMIN }), ...handlers });

export const page = (items, { page: p = 1, limit = 20, total = items.length } = {}) => ({
  items,
  pagination: { page: p, limit, total, totalPages: Math.ceil(total / limit) },
});

export function makeAdminProduct(o = {}) {
  return {
    id: 'p1',
    name: 'Wireless Mouse',
    slug: 'wireless-mouse',
    description: 'A very good mouse',
    price: 49950,
    stock: 7,
    category: { id: CAT_TECH.id, name: CAT_TECH.name, slug: CAT_TECH.slug },
    images: [],
    isActive: true,
    createdAt: '2026-12-01T10:00:00.000Z',
    updatedAt: '2026-12-01T10:00:00.000Z',
    ...o,
  };
}

// Admin API order ke saath user populate karti hai
export const makeAdminOrder = (o = {}) =>
  makeOrder({ user: { id: 'u1', name: 'Asha Verma', email: 'asha@example.com' }, ...o });

export const OVERVIEW = {
  range: { from: '2026-11-12', to: '2026-12-11', days: 30, timezone: 'Asia/Kolkata' },
  currency: 'INR',
  unit: 'paise',
  revenue: { gross: 124800, refunded: 34900, net: 89900, paidOrders: 4, refundedOrders: 2, averageOrderValue: 22475, unitsSold: 9 },
  ordersByStatus: { pending_payment: 1, paid: 2, shipped: 1, delivered: 1, cancelled: 3, total: 8 },
  newCustomers: 3,
};

export const SALES = {
  interval: 'day',
  series: [
    { period: '2026-12-09', revenue: 20000, orders: 1 },
    { period: '2026-12-10', revenue: 14900, orders: 1 },
    { period: '2026-12-11', revenue: 0, orders: 0 },
  ],
  totals: { revenue: 34900, orders: 2 },
};

export const TOP = {
  by: 'revenue',
  limit: 5,
  items: [
    { productId: 'p1', name: 'Wireless Mouse', slug: 'wireless-mouse', currentStock: 25, isActive: true, unitsSold: 3, revenue: 30000, orders: 2 },
    { productId: 'p3', name: 'Old Gadget', slug: 'old-gadget', currentStock: 5, isActive: false, unitsSold: 1, revenue: 30000, orders: 1 },
    { productId: 'p9', name: 'Ghost product', slug: null, currentStock: null, isActive: false, unitsSold: 1, revenue: 7000, orders: 1 },
  ],
};

export const LOW = {
  threshold: 5,
  total: 12,
  outOfStock: 2,
  items: [
    { id: 'l0', name: 'Full HD Webcam', slug: 'full-hd-webcam', stock: 0, price: 199900, category: { name: 'Electronics', slug: 'electronics' } },
    { id: 'l1', name: 'USB-C Hub', slug: 'usb-c-hub', stock: 3, price: 129900, category: { name: 'Electronics', slug: 'electronics' } },
  ],
};

export const statsHandlers = (overrides = {}) => ({
  'GET /admin/stats/overview': () => json(OVERVIEW),
  'GET /admin/stats/sales': () => json(SALES),
  'GET /admin/stats/top-products': () => json(TOP),
  'GET /admin/stats/low-stock': () => json(LOW),
  ...overrides,
});