/* eslint-disable react-refresh/only-export-components -- test helper file */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { vi } from 'vitest';
import { AuthProvider } from '../context/AuthContext';
import { tokenStore } from '../lib/api';

export const USER = {
  id: 'u1',
  name: 'Asha Verma',
  email: 'asha@example.com',
  role: 'user',
  createdAt: '2026-12-01T10:00:00.000Z',
};

export const json = (body, status = 200, headers = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  });

// route: '/path' ya { pathname, state } (router state ke saath)
export function renderApp(ui, { route = '/', loggedIn = false } = {}) {
  if (loggedIn) tokenStore.set('test-token');

  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });

  const result = render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[route]}>
        <AuthProvider>{ui}</AuthProvider>
      </MemoryRouter>
    </QueryClientProvider>
  );

  return { ...result, queryClient };
}

// handlers: { 'GET /cart': () => json(...), 'PATCH /cart/items/:id': (call, [id]) => json(...) }
export function mockServer(handlers = {}) {
  const all = { 'GET /auth/me': () => json({ user: USER }), ...handlers };

  const routes = Object.entries(all).map(([key, handler]) => {
    const [method, pattern] = key.split(' ');
    return { method, handler, regex: new RegExp(`^${pattern.replace(/:\w+/g, '([^/]+)')}$`) };
  });

  const calls = [];

  const fetchMock = vi.fn(async (input, init = {}) => {
    const url = new URL(String(input));
    const method = (init.method || 'GET').toUpperCase();
    const path = url.pathname.replace(/^\/api\/v1/, '');
    const call = {
      method,
      path,
      query: Object.fromEntries(url.searchParams),
      body: init.body ? JSON.parse(init.body) : undefined,
      headers: init.headers ?? {},
    };
    calls.push(call);

    for (const route of routes) {
      const match = route.method === method ? route.regex.exec(path) : null;
      if (match) {
        const result = typeof route.handler === 'function' ? await route.handler(call, match.slice(1)) : route.handler;
        return result instanceof Response ? result : json(result);
      }
    }
    return json({ error: `No mock for ${method} ${path}` }, 404);
  });

  vi.stubGlobal('fetch', fetchMock);

  return {
    calls,
    fetchMock,
    to: (method, path) => calls.filter((c) => c.method === method && c.path === path),
  };
}

export function makeLine(overrides = {}) {
  return {
    productId: 'p1',
    quantity: 1,
    name: 'Wireless Mouse',
    slug: 'wireless-mouse',
    image: null,
    unitPrice: 79900,
    lineTotal: 79900,
    stock: 25,
    payable: true,
    issue: null,
    message: null,
    ...overrides,
  };
}

export function makeCart(lines = []) {
  return {
    items: lines,
    itemCount: lines.reduce((n, l) => n + l.quantity, 0),
    subtotal: lines.filter((l) => l.payable).reduce((s, l) => s + l.lineTotal, 0),
    hasIssues: lines.some((l) => !l.payable),
    currency: 'INR',
    unit: 'paise',
  };
}

export function makeOrder(overrides = {}) {
  const now = Date.now();
  return {
    id: '65f1a2b3c4d5e6f7a8b9c0d1',
    user: 'u1',
    items: [
      { product: 'p1', name: 'Wireless Mouse', slug: 'wireless-mouse', image: null, price: 79900, quantity: 1, lineTotal: 79900 },
    ],
    shippingAddress: {
      fullName: 'Asha Verma',
      phone: '9876543210',
      line1: '12 MG Road',
      line2: '',
      city: 'Pune',
      state: 'Maharashtra',
      postalCode: '411001',
    },
    subtotal: 79900,
    shippingFee: 0,
    totalAmount: 79900,
    status: 'pending_payment',
    statusHistory: [{ status: 'pending_payment', at: new Date(now).toISOString(), by: 'u1' }],
    payment: { status: 'unpaid' },
    expiresAt: new Date(now + 30 * 60 * 1000).toISOString(),
    createdAt: new Date(now).toISOString(),
    ...overrides,
  };
}