import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import RequireAuth from '../components/RequireAuth';
import CheckoutPage from '../pages/CheckoutPage';
import { json, makeCart, makeLine, makeOrder, mockServer, renderApp } from '../test/utils';

function mountCheckout(handlers = {}) {
  const server = mockServer({
    'GET /cart': () => json(makeCart([makeLine()])),
    ...handlers,
  });

  renderApp(
    <Routes>
      <Route element={<RequireAuth />}>
        <Route path="/checkout" element={<CheckoutPage />} />
        <Route path="/orders/:id" element={<p>Order page</p>} />
        <Route path="/cart" element={<p>Cart page</p>} />
      </Route>
    </Routes>,
    { route: '/checkout', loggedIn: true }
  );

  return { ...server, user: userEvent.setup() };
}

async function fillAddress(user, { line1 = '12 MG Road' } = {}) {
  await user.type(await screen.findByLabelText('Phone'), '9876543210');
  await user.type(screen.getByLabelText('Address line 1'), line1);
  await user.type(screen.getByLabelText('City'), 'Pune');
  await user.type(screen.getByLabelText('State'), 'Maharashtra');
  await user.type(screen.getByLabelText('PIN code'), '411001');
}

const placeButton = () => screen.getByRole('button', { name: /place order/i });
const keysOf = (server) => server.to('POST', '/orders').map((c) => c.headers['Idempotency-Key']);

describe('CheckoutPage', () => {
  it('prefills the name and shows the order summary', async () => {
    mountCheckout();

    expect(await screen.findByLabelText('Full name')).toHaveValue('Asha Verma');
    expect(screen.getByText('Wireless Mouse × 1')).toBeInTheDocument();
    expect(placeButton()).toHaveTextContent('₹799');
  });

  it('validates in the browser first: field errors, and no request is sent', async () => {
    const server = mountCheckout();
    await screen.findByLabelText('Phone');

    await server.user.click(placeButton());

    expect(await screen.findByText('Enter a valid 10-digit mobile number')).toBeInTheDocument();
    expect(screen.getByText('Enter a valid 6-digit PIN code')).toBeInTheDocument();
    expect(screen.getByText('Enter the street address')).toBeInTheDocument();
    expect(server.to('POST', '/orders')).toHaveLength(0);
  });

  it('places the order with an Idempotency-Key and only the address, then goes to the order page', async () => {
    const server = mountCheckout({ 'POST /orders': () => json(makeOrder(), 201) });

    await fillAddress(server.user);
    await server.user.click(placeButton());

    expect(await screen.findByText('Order page')).toBeInTheDocument();

    const [call] = server.to('POST', '/orders');
    expect(call.headers['Idempotency-Key']).toMatch(/^[A-Za-z0-9_-]{8,100}$/);
    expect(call.body).toEqual({
      shippingAddress: {
        fullName: 'Asha Verma',
        phone: '9876543210',
        line1: '12 MG Road',
        line2: '',
        city: 'Pune',
        state: 'Maharashtra',
        postalCode: '411001',
      },
    });
  });

  it('a double-click sends one request', async () => {
    const server = mountCheckout({
      'POST /orders': async () => {
        await new Promise((r) => setTimeout(r, 80));
        return json(makeOrder(), 201);
      },
    });

    await fillAddress(server.user);
    await server.user.dblClick(placeButton());

    expect(await screen.findByText('Order page')).toBeInTheDocument();
    expect(server.to('POST', '/orders')).toHaveLength(1);
  });

  it('lists every item the server could not sell and stays on the page', async () => {
    const server = mountCheckout({
      'POST /orders': () =>
        json(
          {
            error: 'Some items in your cart cannot be ordered. Review your cart and try again',
            details: [{ productId: 'p1', name: 'Wireless Mouse', issue: 'out_of_stock', message: 'Out of stock' }],
          },
          409
        ),
    });

    await fillAddress(server.user);
    await server.user.click(placeButton());

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Some items in your cart cannot be ordered');
    expect(alert).toHaveTextContent('Wireless Mouse: Out of stock');
    expect(screen.getByRole('link', { name: 'Go to your cart' })).toBeInTheDocument();
    expect(screen.queryByText('Order page')).not.toBeInTheDocument();
  });

  it('shows server field errors next to the field', async () => {
    const server = mountCheckout({
      'POST /orders': () =>
        json({ error: 'Validation failed', details: [{ field: 'shippingAddress.phone', message: 'Phone looks wrong' }] }, 400),
    });

    await fillAddress(server.user);
    await server.user.click(placeButton());

    expect(await screen.findByText('Phone looks wrong')).toBeInTheDocument();
  });

  it('a retry sends the SAME key (server returns the earlier order); changing the address makes a NEW key', async () => {
    const server = mountCheckout({ 'POST /orders': () => json({ error: 'Server error' }, 500) });

    await fillAddress(server.user);

    await server.user.click(placeButton());
    await waitFor(() => expect(server.to('POST', '/orders')).toHaveLength(1));

    await server.user.click(placeButton());
    await waitFor(() => expect(server.to('POST', '/orders')).toHaveLength(2));

    await server.user.type(screen.getByLabelText('Address line 2 (optional)'), 'Near the park');
    await server.user.click(placeButton());
    await waitFor(() => expect(server.to('POST', '/orders')).toHaveLength(3));

    const [first, second, third] = keysOf(server);
    expect(second).toBe(first);
    expect(third).not.toBe(first);
  });

  it('blocks checkout while the cart has problems', async () => {
    mountCheckout({
      'GET /cart': () =>
        json(makeCart([makeLine({ payable: false, issue: 'out_of_stock', message: 'Out of stock', stock: 0 })])),
    });

    expect(await screen.findByRole('link', { name: 'Review your cart' })).toBeInTheDocument();
    expect(placeButton()).toBeDisabled();
  });

  it('shows a message when the cart is empty', async () => {
    mountCheckout({ 'GET /cart': () => json(makeCart([])) });

    expect(await screen.findByText('Your cart is empty')).toBeInTheDocument();
    expect(screen.queryByLabelText('Phone')).not.toBeInTheDocument();
  });
});