import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import AddToCart from '../components/AddToCart';
import { json, makeCart, makeLine, mockServer, renderApp } from '../test/utils';

const PRODUCT = { id: 'p1', name: 'Wireless Mouse', stock: 5 };

function mountAdd({ product = PRODUCT, handlers = {}, loggedIn = true } = {}) {
  const server = mockServer({ 'GET /cart': () => json(makeCart([])), ...handlers });

  renderApp(
    <Routes>
      <Route path="/p" element={<AddToCart product={product} />} />
      <Route path="/login" element={<p>Login page</p>} />
      <Route path="/cart" element={<p>Cart page</p>} />
    </Routes>,
    { route: '/p', loggedIn }
  );

  return { ...server, user: userEvent.setup() };
}

async function readyButton(name = 'Add to cart') {
  const button = await screen.findByRole('button', { name });
  await waitFor(() => expect(button).toBeEnabled()); // login check khatam hone tak disabled
  return button;
}

describe('AddToCart', () => {
  it('sends a visitor who is not logged in to the login page, without calling the cart API', async () => {
    const server = mountAdd({ loggedIn: false });

    await server.user.click(await readyButton());

    expect(await screen.findByText('Login page')).toBeInTheDocument();
    expect(server.to('POST', '/cart/items')).toHaveLength(0);
    expect(server.to('GET', '/cart')).toHaveLength(0);
  });

  it('adds the chosen quantity and offers a link to the cart', async () => {
    const server = mountAdd({
      handlers: { 'POST /cart/items': () => json(makeCart([makeLine({ quantity: 3 })])) },
    });

    await readyButton();
    await server.user.selectOptions(screen.getByLabelText('Quantity'), '3');
    await server.user.click(screen.getByRole('button', { name: 'Add to cart' }));

    expect(await screen.findByText(/Added to cart/)).toBeInTheDocument();
    expect(server.to('POST', '/cart/items')[0].body).toEqual({ productId: 'p1', quantity: 3 });
    expect(screen.getByRole('link', { name: 'View cart' })).toHaveAttribute('href', '/cart');

    // Stock 5, cart mein 3: ab sirf 2 aur jodi ja sakti hain
    await waitFor(() => expect(screen.getByLabelText('Quantity').querySelectorAll('option')).toHaveLength(2));
  });

  it('is blocked when the cart already holds the most you can buy', async () => {
    mountAdd({ handlers: { 'GET /cart': () => json(makeCart([makeLine({ quantity: 5 })])) } });

    expect(await screen.findByText('You already have the maximum quantity in your cart.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add to cart' })).toBeDisabled();
  });

  it('an out-of-stock product cannot be added', async () => {
    mountAdd({ product: { ...PRODUCT, stock: 0 } });

    expect(await screen.findByRole('button', { name: 'Out of stock' })).toBeDisabled();
    expect(screen.queryByLabelText('Quantity')).not.toBeInTheDocument();
  });

  it('shows the message when the server refuses', async () => {
    const server = mountAdd({
      handlers: { 'POST /cart/items': () => json({ error: 'Only 3 in stock' }, 409) },
    });

    await server.user.click(await readyButton());

    expect(await screen.findByRole('alert')).toHaveTextContent('Only 3 in stock');
  });
});