import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import AdminOrderPage from '../pages/admin/AdminOrderPage';
import AdminOrdersPage from '../pages/admin/AdminOrdersPage';
import { adminSession, makeAdminOrder, page } from '../test/adminFactories';
import { json, mockServer, renderApp } from '../test/utils';

const ID = '65f1a2b3c4d5e6f7a8b9c0d1';
const now = () => new Date().toISOString();
const PAID = () =>
  makeAdminOrder({
    status: 'paid',
    payment: { status: 'paid', razorpayPaymentId: 'pay_x1', paidAt: now() },
    statusHistory: [
      { status: 'pending_payment', at: now(), by: 'u1' },
      { status: 'paid', at: now(), by: null },
    ],
  });

describe('AdminOrdersPage', () => {
  function mountList(handler, route = '/admin/orders') {
    const server = mockServer({ ...adminSession(), 'GET /admin/orders': handler });
    renderApp(
      <Routes>
        <Route path="/admin/orders" element={<AdminOrdersPage />} />
      </Routes>,
      { route, loggedIn: true }
    );
    return { ...server, user: userEvent.setup() };
  }

  it('lists orders with customer, total, status and payment', async () => {
    mountList(() =>
      json(
        page([
          makeAdminOrder(),
          makeAdminOrder({ id: '75f1a2b3c4d5e6f7a8b9ffff', user: null, status: 'cancelled', payment: { status: 'refund_failed' } }),
        ])
      )
    );

    const link = await screen.findByRole('link', { name: 'Order #A8B9C0D1' });
    expect(link).toHaveAttribute('href', `/admin/orders/${ID}`);
    expect(screen.getByText('Asha Verma')).toBeInTheDocument();
    expect(screen.getByText('asha@example.com')).toBeInTheDocument();
    expect(screen.getByText('Deleted account')).toBeInTheDocument();
    expect(screen.getByText('Needs attention')).toBeInTheDocument(); // refund fail hua order
  });

  it('the status filter goes back to page 1; garbage in the URL is ignored', async () => {
    const server = mountList(() => json(page([])), '/admin/orders?status=hacked&page=3');
    await screen.findByText('No orders yet').catch(() => screen.findByText('This page does not exist'));
    expect(server.to('GET', '/admin/orders')[0].query).toEqual({ page: '3', limit: '20' });

    await server.user.selectOptions(screen.getByLabelText('Status'), 'paid');
    await waitFor(() => expect(server.to('GET', '/admin/orders').at(-1).query).toEqual({ status: 'paid', page: '1', limit: '20' }));
  });

  it('shows an error with a retry button', async () => {
    mountList(() => json({ error: 'Server error' }, 500));
    expect(await screen.findByText('Could not load orders')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });
});

describe('AdminOrderPage', () => {
  function mountOrder(order, handlers = {}) {
    const server = mockServer({ ...adminSession(), 'GET /admin/orders/:id': () => json(order), ...handlers });
    renderApp(
      <Routes>
        <Route path="/admin/orders/:id" element={<AdminOrderPage />} />
      </Routes>,
      { route: `/admin/orders/${ID}`, loggedIn: true }
    );
    return { ...server, user: userEvent.setup() };
  }
  const ready = () => screen.findByRole('heading', { name: 'Order #A8B9C0D1' });

  it('shows the customer, items, address, payment id and who did what', async () => {
    const order = PAID();
    order.statusHistory.push({ status: 'shipped', at: now(), by: 'admin-7' });
    mountOrder(order);
    await ready();

    expect(screen.getByText('asha@example.com')).toBeInTheDocument();
    expect(screen.getByText('Wireless Mouse')).toBeInTheDocument();
    expect(screen.getByText('pay_x1')).toBeInTheDocument();
    expect(screen.getByText(/12 MG Road/)).toBeInTheDocument();

    const [first, second, third] = within(screen.getByRole('list', { name: 'Order history' })).getAllByRole('listitem');
    expect(first).toHaveTextContent('Awaiting payment');
    expect(first).toHaveTextContent('customer');
    expect(second).toHaveTextContent('automatic');
    expect(third).toHaveTextContent('staff');
  });

  it.each([
    ['pending_payment', ['Cancel order']],
    ['paid', ['Mark as shipped', 'Cancel and refund']],
    ['shipped', ['Mark as delivered']],
    ['delivered', []],
    ['cancelled', []],
  ])('a %s order offers exactly the allowed actions', async (status, allowed) => {
    mountOrder(makeAdminOrder({ status }));
    await ready();

    for (const label of ['Cancel order', 'Mark as shipped', 'Cancel and refund', 'Mark as delivered', 'Retry refund']) {
      const button = screen.queryByRole('button', { name: label });
      if (allowed.includes(label)) expect(button).toBeInTheDocument();
      else expect(button).not.toBeInTheDocument();
    }
    expect(screen.queryByRole('button', { name: /paid/i })).not.toBeInTheDocument(); // "paid" admin kabhi nahi kar sakta
  });

  it('marks as shipped, and the customer details stay (the reply does not carry them)', async () => {
    const server = mountOrder(PAID(), {
      'PATCH /admin/orders/:id/status': () =>
        json({ ...PAID(), user: 'u1', status: 'shipped', statusHistory: [...PAID().statusHistory, { status: 'shipped', at: now(), by: 'admin-7' }] }),
    });
    await ready();

    await server.user.click(screen.getByRole('button', { name: 'Mark as shipped' }));

    expect(await screen.findByRole('button', { name: 'Mark as delivered' })).toBeInTheDocument();
    expect(server.to('PATCH', `/admin/orders/${ID}/status`)[0].body).toEqual({ status: 'shipped' });
    expect(screen.getByText('asha@example.com')).toBeInTheDocument(); // gayab nahi hua
  });

  it('cancel-and-refund asks first, then shows the refund note', async () => {
    const refunded = { ...PAID(), user: 'u1', status: 'cancelled', payment: { status: 'refunded', refundId: 'rfnd_1', refundedAt: now() } };
    const server = mountOrder(PAID(), { 'PATCH /admin/orders/:id/status': () => json(refunded) });
    await ready();

    await server.user.click(screen.getByRole('button', { name: 'Cancel and refund' }));
    expect(server.to('PATCH', `/admin/orders/${ID}/status`)).toHaveLength(0);
    await server.user.click(screen.getByRole('button', { name: 'Yes, cancel and refund' }));

    expect(await screen.findByText(/was refunded/)).toBeInTheDocument();
    expect(server.to('PATCH', `/admin/orders/${ID}/status`)[0].body).toEqual({ status: 'cancelled' });
    expect(screen.queryByRole('button', { name: 'Cancel and refund' })).not.toBeInTheDocument();
  });

  it('a failed refund can be retried until it works', async () => {
    const failed = makeAdminOrder({ status: 'cancelled', payment: { status: 'refund_failed', razorpayPaymentId: 'pay_x1' } });
    let attempt = 0;
    const server = mountOrder(failed, {
      'POST /admin/orders/:id/refund/retry': () => {
        attempt += 1;
        return json({ ...failed, user: 'u1', payment: attempt === 1 ? { status: 'refund_failed' } : { status: 'refunded', refundId: 'rfnd_1' } });
      },
    });
    await ready();
    expect(screen.getByText(/refund failed at the payment gateway/i)).toBeInTheDocument();

    await server.user.click(screen.getByRole('button', { name: 'Retry refund' }));
    await waitFor(() => expect(server.to('POST', `/admin/orders/${ID}/refund/retry`)).toHaveLength(1));
    expect(await screen.findByRole('button', { name: 'Retry refund' })).toBeInTheDocument(); // abhi bhi fail

    await server.user.click(screen.getByRole('button', { name: 'Retry refund' }));
    expect(await screen.findByText(/was refunded/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Retry refund' })).not.toBeInTheDocument();
  });

  it("shows the server's reason when a change is refused", async () => {
    const server = mountOrder(PAID(), {
      'PATCH /admin/orders/:id/status': () => json({ error: 'Order is "shipped" and cannot be changed to "shipped"' }, 409),
    });
    await ready();

    await server.user.click(screen.getByRole('button', { name: 'Mark as shipped' }));

    expect(await screen.findByText(/cannot be changed to/)).toBeInTheDocument();
  });

  it('an unknown order is "not found"', async () => {
    mockServer({ ...adminSession(), 'GET /admin/orders/:id': () => json({ error: 'Order not found' }, 404) });
    renderApp(
      <Routes>
        <Route path="/admin/orders/:id" element={<AdminOrderPage />} />
      </Routes>,
      { route: `/admin/orders/${ID}`, loggedIn: true }
    );
    expect(await screen.findByRole('heading', { name: 'Order not found' })).toBeInTheDocument();
  });
});