import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import CartPage from '../pages/CartPage';
import { json, makeCart, makeLine, mockServer, renderApp } from '../test/utils';

function mountCart(handlers) {
  const server = mockServer(handlers);
  renderApp(<CartPage />, { route: '/cart', loggedIn: true });
  return { ...server, user: userEvent.setup() };
}

const TWO_LINES = () =>
  makeCart([
    makeLine({ quantity: 2, lineTotal: 159800 }),
    makeLine({ productId: 'p2', name: 'Mechanical Keyboard', slug: 'mechanical-keyboard', unitPrice: 349900, lineTotal: 349900 }),
  ]);

describe('CartPage', () => {
  it('shows lines, unit prices, line totals and the summary', async () => {
    mountCart({ 'GET /cart': () => json(TWO_LINES()) });

    expect(await screen.findByText('Wireless Mouse')).toBeInTheDocument();
    expect(screen.getByText('Mechanical Keyboard')).toBeInTheDocument();
    expect(screen.getByText('₹799 each')).toBeInTheDocument();
    expect(screen.getByText('₹1,598')).toBeInTheDocument();
    expect(screen.getByText('3 items')).toBeInTheDocument();

    const summary = screen.getByRole('complementary', { name: 'Order summary' });
    expect(within(summary).getAllByText('₹5,097')).toHaveLength(2); // subtotal aur total
    expect(within(summary).getByText('Free')).toBeInTheDocument();
    expect(within(summary).getByRole('link', { name: 'Proceed to checkout' })).toHaveAttribute('href', '/checkout');
  });

  it('charges shipping and nudges towards free shipping below the threshold', async () => {
    mountCart({ 'GET /cart': () => json(makeCart([makeLine({ unitPrice: 10000, lineTotal: 10000 })])) });

    await screen.findByText('Wireless Mouse');
    expect(screen.getByText('₹49')).toBeInTheDocument();
    expect(screen.getByText('Add ₹399 more for free shipping.')).toBeInTheDocument();
  });

  it('+ sets the EXACT next quantity on the server and shows the new cart', async () => {
    const server = mountCart({
      'GET /cart': () => json(TWO_LINES()),
      'PATCH /cart/items/:id': (call) =>
        json(makeCart([makeLine({ quantity: call.body.quantity, lineTotal: 79900 * call.body.quantity })])),
    });
    await screen.findByText('Wireless Mouse');

    const group = screen.getByRole('group', { name: 'Quantity for Wireless Mouse' });
    await server.user.click(within(group).getByRole('button', { name: 'Increase quantity of Wireless Mouse' }));

    await waitFor(() => expect(server.to('PATCH', '/cart/items/p1')).toHaveLength(1));
    expect(server.to('PATCH', '/cart/items/p1')[0].body).toEqual({ quantity: 3 });
    await waitFor(() =>
      expect(within(screen.getByRole('group', { name: 'Quantity for Wireless Mouse' })).getByText('3')).toBeInTheDocument()
    );
  });

  it('- is disabled at quantity 1 and + is disabled at the limit', async () => {
    mountCart({
      'GET /cart': () => json(makeCart([makeLine({ quantity: 1 }), makeLine({ productId: 'p2', name: 'Keyboard', slug: 'k', quantity: 10, stock: 50 })])),
    });
    await screen.findByText('Wireless Mouse');

    expect(screen.getByRole('button', { name: 'Decrease quantity of Wireless Mouse' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Increase quantity of Keyboard' })).toBeDisabled();
  });

  it('Remove deletes the line, and the last one leaves an empty-cart message', async () => {
    const server = mountCart({
      'GET /cart': () => json(makeCart([makeLine()])),
      'DELETE /cart/items/:id': () => json(makeCart([])),
    });
    await screen.findByText('Wireless Mouse');

    await server.user.click(screen.getByRole('button', { name: 'Remove Wireless Mouse from cart' }));

    expect(await screen.findByText('Your cart is empty')).toBeInTheDocument();
    expect(server.to('DELETE', '/cart/items/p1')).toHaveLength(1);
  });

  it('Clear cart asks first, and does nothing if you say No', async () => {
    const server = mountCart({
      'GET /cart': () => json(makeCart([makeLine()])),
      'DELETE /cart': () => json(makeCart([])),
    });
    await screen.findByText('Wireless Mouse');

    await server.user.click(screen.getByRole('button', { name: 'Clear cart' }));
    await server.user.click(screen.getByRole('button', { name: 'No' }));
    expect(server.to('DELETE', '/cart')).toHaveLength(0);

    await server.user.click(screen.getByRole('button', { name: 'Clear cart' }));
    await server.user.click(screen.getByRole('button', { name: 'Yes, clear cart' }));
    expect(await screen.findByText('Your cart is empty')).toBeInTheDocument();
    expect(server.to('DELETE', '/cart')).toHaveLength(1);
  });

  it('a line with a stock problem is flagged, checkout is blocked, and "Reduce" fixes it', async () => {
    const server = mountCart({
      'GET /cart': () =>
        json(makeCart([makeLine({ quantity: 3, stock: 1, payable: false, issue: 'insufficient_stock', message: 'Only 1 left' })])),
      'PATCH /cart/items/:id': () => json(makeCart([makeLine({ quantity: 1 })])),
    });

    expect(await screen.findByText(/Only 1 left/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Proceed to checkout' })).toBeDisabled();
    expect(screen.getByText('Fix the items marked above to continue.')).toBeInTheDocument();

    await server.user.click(screen.getByRole('button', { name: 'Reduce to 1' }));

    await waitFor(() => expect(server.to('PATCH', '/cart/items/p1')[0]?.body).toEqual({ quantity: 1 }));
    expect(await screen.findByRole('link', { name: 'Proceed to checkout' })).toBeInTheDocument();
  });

  it('an unavailable product can only be removed', async () => {
    mountCart({
      'GET /cart': () =>
        json(makeCart([makeLine({ stock: 0, unitPrice: 0, lineTotal: 0, payable: false, issue: 'unavailable', message: 'This product is no longer available' })])),
    });

    expect(await screen.findByText('This product is no longer available')).toBeInTheDocument();
    expect(screen.queryByRole('group', { name: /Quantity for/ })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Remove Wireless Mouse from cart' })).toBeEnabled();
  });

  it('shows the server message when an update is refused', async () => {
    const server = mountCart({
      'GET /cart': () => json(makeCart([makeLine({ quantity: 2 })])),
      'PATCH /cart/items/:id': () => json({ error: 'Only 3 in stock' }, 409),
    });
    await screen.findByText('Wireless Mouse');

    await server.user.click(screen.getByRole('button', { name: 'Increase quantity of Wireless Mouse' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Only 3 in stock');
  });

  it('shows an empty cart and a way back to the shop', async () => {
    mountCart({ 'GET /cart': () => json(makeCart([])) });

    expect(await screen.findByText('Your cart is empty')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Browse products' })).toHaveAttribute('href', '/products');
  });
});