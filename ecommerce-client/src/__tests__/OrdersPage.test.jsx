import { screen, waitFor, within } from '@testing-library/react';import userEvent from '@testing-library/user-event';
import { Route, Routes } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import RequireAuth from '../components/RequireAuth';
import OrdersPage from '../pages/OrdersPage';
import { json, makeOrder, mockServer, renderApp } from '../test/utils';

const PAGE = (items, total = items.length) => ({
  items,
  pagination: { page: 1, limit: 10, total, totalPages: Math.ceil(total / 10) },
});

function mountOrders(handler, route = '/orders') {
  const server = mockServer({ 'GET /orders': handler });
  renderApp(
    <Routes>
      <Route element={<RequireAuth />}>
        <Route path="/orders" element={<OrdersPage />} />
      </Route>
    </Routes>,
    { route, loggedIn: true }
  );
  return { ...server, user: userEvent.setup() };
}

describe('OrdersPage', () => {
  it('lists orders with id, items, total and status, each linking to its page', async () => {
    mountOrders(() =>
      json(
        PAGE([
          makeOrder(),
          makeOrder({
            id: '75f1a2b3c4d5e6f7a8b9ffff',
            status: 'delivered',
            totalAmount: 129950,
            items: [
              { product: 'a', name: 'Keyboard', slug: 'k', image: null, price: 1, quantity: 1, lineTotal: 1 },
              { product: 'b', name: 'Mouse', slug: 'm', image: null, price: 1, quantity: 1, lineTotal: 1 },
            ],
          }),
        ])
      )
    );

    const link = await screen.findByRole('link', { name: 'Order #A8B9C0D1' });
    expect(link).toHaveAttribute('href', '/orders/65f1a2b3c4d5e6f7a8b9c0d1');
        // Sirf orders ki list ke andar: dropdown ke options alag cheez hain
    const list = within(screen.getByRole('list'));
    expect(list.getByText('Awaiting payment')).toBeInTheDocument();
    expect(list.getByText('Delivered')).toBeInTheDocument();
    expect(list.getByText('Keyboard + 1 more')).toBeInTheDocument();
    expect(list.getByText('₹1,299.50')).toBeInTheDocument();
  });

  it('the status filter goes to the API and back to page 1', async () => {
    const server = mountOrders(() => json(PAGE([])), '/orders?page=3');
    await screen.findByText('No orders yet');

    await server.user.selectOptions(screen.getByLabelText('Status'), 'paid');

    await waitFor(() => {
      const last = server.to('GET', '/orders').at(-1).query;
      expect(last.status).toBe('paid');
      expect(last.page).toBe('1');
    });
  });

  it('reads the page and status from the URL and ignores nonsense', async () => {
    const server = mountOrders(() => json(PAGE([])), '/orders?status=hacked&page=abc');
    await screen.findByText('No orders yet');

    expect(server.to('GET', '/orders')[0].query).toEqual({ page: '1', limit: '10' });
  });

  it('an empty filtered list says so', async () => {
    mountOrders(() => json(PAGE([])), '/orders?status=shipped');
    expect(await screen.findByText('No orders with this status')).toBeInTheDocument();
  });

  it('shows the error and a retry button', async () => {
    mountOrders(() => json({ error: 'Server error', requestId: 'req-5' }, 500));

    expect(await screen.findByText('Could not load your orders')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });
});