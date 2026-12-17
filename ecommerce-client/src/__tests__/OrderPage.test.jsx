import { act, screen, waitFor, within } from '@testing-library/react';import userEvent from '@testing-library/user-event';
import { Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import RequireAuth from '../components/RequireAuth';
import OrderPage from '../pages/OrderPage';
import { json, makeOrder, mockServer, renderApp } from '../test/utils';

class FakeRazorpay {
  static instances = [];
  constructor(options) {
    this.options = options;
    this.listeners = {};
    FakeRazorpay.instances.push(this);
  }
  on(event, fn) {
    this.listeners[event] = fn;
  }
  open() {}
}

const SESSION = {
  orderId: '65f1a2b3c4d5e6f7a8b9c0d1',
  razorpayOrderId: 'order_abc12345',
  amount: 79900,
  currency: 'INR',
  keyId: 'rzp_test_key',
};
const RESPONSE = {
  razorpay_order_id: 'order_abc12345',
  razorpay_payment_id: 'pay_x1',
  razorpay_signature: 'a'.repeat(64),
};
const PAID = () =>
  makeOrder({
    status: 'paid',
    payment: { status: 'paid', paidAt: new Date().toISOString() },
    statusHistory: [
      { status: 'pending_payment', at: new Date().toISOString(), by: 'u1' },
      { status: 'paid', at: new Date().toISOString(), by: null },
    ],
  });

beforeEach(() => {
  FakeRazorpay.instances = [];
  window.Razorpay = FakeRazorpay;
});
afterEach(() => {
  delete window.Razorpay;
  document.head.innerHTML = '';
});

function mountOrder({ order = makeOrder(), autoPay = false, handlers = {} } = {}) {
  const server = mockServer({
    'GET /orders/:id': () => json(order),
    'POST /payments/create': () => json(SESSION),
    ...handlers,
  });

  const path = `/orders/${order.id}`;
  renderApp(
    <Routes>
      <Route element={<RequireAuth />}>
        <Route path="/orders/:id" element={<OrderPage />} />
        <Route path="/orders" element={<p>Orders list</p>} />
      </Route>
    </Routes>,
    { route: autoPay ? { pathname: path, state: { autoPay: true } } : path, loggedIn: true }
  );

  return { ...server, user: userEvent.setup() };
}

const popup = async () => {
  await waitFor(() => expect(FakeRazorpay.instances).toHaveLength(1));
  return FakeRazorpay.instances[0];
};

describe('OrderPage: viewing', () => {
  it('shows a pending order with a countdown and the Pay button', async () => {
    mountOrder();

    expect(await screen.findByRole('heading', { name: 'Order #A8B9C0D1' })).toBeInTheDocument();
        // Badge heading ke saath wale div mein hai (history ki entry alag jagah hai)
    const head = screen.getByRole('heading', { name: 'Order #A8B9C0D1' }).parentElement;
    expect(within(head).getByText('Awaiting payment')).toBeInTheDocument();
    expect(screen.getByText(/Complete your payment within/)).toBeInTheDocument();
    expect(screen.getByText('Wireless Mouse')).toBeInTheDocument();
    expect(screen.getByText('12 MG Road', { exact: false })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Pay ₹799' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Cancel order' })).toBeInTheDocument();
  });

  it('an expired order cannot be paid', async () => {
    mountOrder({ order: makeOrder({ expiresAt: new Date(Date.now() - 60_000).toISOString() }) });

    expect(await screen.findByText('This order has expired')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Pay/ })).not.toBeInTheDocument();
  });

  it('a shipped order has no pay or cancel actions', async () => {
    mountOrder({ order: makeOrder({ status: 'shipped', payment: { status: 'paid' } }) });

    expect(await screen.findByText('Your order is on its way')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Cancel order' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Pay/ })).not.toBeInTheDocument();
  });

  it('shows "Order not found" for a missing or foreign order', async () => {
    mountOrder({ handlers: { 'GET /orders/:id': () => json({ error: 'Order not found' }, 404) } });

    expect(await screen.findByText('Order not found', { selector: 'h1' })).toBeInTheDocument();
  });
});

describe('OrderPage: paying', () => {
  it('opens the popup automatically after checkout, with what the SERVER decided', async () => {
    const server = mountOrder({ autoPay: true });

    const rzp = await popup();
    expect(rzp.options).toMatchObject({
      key: 'rzp_test_key',
      order_id: 'order_abc12345',
      amount: 79900,
      currency: 'INR',
      prefill: { email: 'asha@example.com' },
    });
    expect(server.to('POST', '/payments/create')[0].body).toEqual({ orderId: '65f1a2b3c4d5e6f7a8b9c0d1' });
  });

  it('a successful payment is verified on the server and then shown as paid', async () => {
    const server = mountOrder({ autoPay: true, handlers: { 'POST /payments/verify': () => json(PAID()) } });

    const rzp = await popup();
    await act(async () => {
      await rzp.options.handler(RESPONSE);
    });

    expect(await screen.findByText('Payment received')).toBeInTheDocument();
    expect(server.to('POST', '/payments/verify')[0].body).toEqual(RESPONSE);
    expect(screen.queryByRole('button', { name: /^Pay/ })).not.toBeInTheDocument();
  });

  it('closing the popup keeps the order and lets you pay again', async () => {
    const server = mountOrder({ autoPay: true });

    const rzp = await popup();
    act(() => rzp.options.modal.ondismiss());

    expect(await screen.findByText(/Payment was not completed/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Pay ₹799' })).toBeEnabled();
    expect(server.to('POST', '/payments/verify')).toHaveLength(0);
  });

  it('a failed attempt is explained when the popup is closed', async () => {
    mountOrder({ autoPay: true });

    const rzp = await popup();
    act(() => rzp.listeners['payment.failed']({ error: { description: 'Card declined' } }));
    act(() => rzp.options.modal.ondismiss());

    expect(await screen.findByText('Payment failed: Card declined. You can try again.')).toBeInTheDocument();
  });

  it('if the verify call cannot reach the server, we say "confirming", never "failed", and hide Pay', async () => {
    mountOrder({
      autoPay: true,
      handlers: {
        'POST /payments/verify': () => {
          throw new TypeError('Failed to fetch');
        },
      },
    });

    const rzp = await popup();
    await act(async () => {
      await rzp.options.handler(RESPONSE);
    });

    expect(await screen.findByText('Confirming your payment…')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Pay/ })).not.toBeInTheDocument();
  });

  it('a definite refusal from the server (order was cancelled) is shown as an error', async () => {
    mountOrder({
      autoPay: true,
      handlers: {
        'POST /payments/verify': () =>
          json({ error: 'This order was cancelled before your payment arrived. The amount will be refunded' }, 409),
      },
    });

    const rzp = await popup();
    await act(async () => {
      await rzp.options.handler(RESPONSE);
    });

    expect(await screen.findByText(/cancelled before your payment arrived/)).toBeInTheDocument();
    expect(screen.queryByText('Confirming your payment…')).not.toBeInTheDocument();
  });

  it('explains a payment window that could not load', async () => {
    delete window.Razorpay;
    const server = mountOrder();

    await server.user.click(await screen.findByRole('button', { name: 'Pay ₹799' }));
    await waitFor(() => expect(document.querySelector('script[src*="checkout.razorpay.com"]')).not.toBeNull());
    act(() => document.querySelector('script[src*="checkout.razorpay.com"]').dispatchEvent(new Event('error')));

    expect(await screen.findByText(/Could not load the payment window/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Pay ₹799' })).toBeEnabled();
  });

  it('the Pay button opens a popup, and a second click while it is open does nothing', async () => {
    const server = mountOrder();

    await server.user.click(await screen.findByRole('button', { name: 'Pay ₹799' }));
    await popup();

    expect(screen.getByRole('button', { name: 'Waiting for payment…' })).toBeDisabled();
    expect(server.to('POST', '/payments/create')).toHaveLength(1);
  });
});

describe('OrderPage: cancelling', () => {
  it('asks first, then cancels and explains the refund', async () => {
    const cancelled = makeOrder({
      status: 'cancelled',
      payment: { status: 'refunded' },
    });
    const server = mountOrder({
      order: PAID(),
      handlers: { 'POST /orders/:id/cancel': () => json(cancelled) },
    });

    await server.user.click(await screen.findByRole('button', { name: 'Cancel order' }));
    expect(server.to('POST', '/orders/65f1a2b3c4d5e6f7a8b9c0d1/cancel')).toHaveLength(0);

    await server.user.click(screen.getByRole('button', { name: 'Yes, cancel order' }));

    expect(await screen.findByText(/has been refunded/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Cancel order' })).not.toBeInTheDocument();
  });

  it('shows the server message when cancelling is refused', async () => {
    const server = mountOrder({
      handlers: {
        'POST /orders/:id/cancel': () => json({ error: 'Order is "shipped" and cannot be changed to "cancelled"' }, 409),
      },
    });

    await server.user.click(await screen.findByRole('button', { name: 'Cancel order' }));
    await server.user.click(screen.getByRole('button', { name: 'Yes, cancel order' }));

    expect(await screen.findByText(/cannot be changed to/)).toBeInTheDocument();
  });
});