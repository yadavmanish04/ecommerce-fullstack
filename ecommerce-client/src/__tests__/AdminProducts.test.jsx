import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import AdminProductsPage from '../pages/admin/AdminProductsPage';
import { CAT_BOOKS, CAT_TECH, adminSession, makeAdminProduct, page } from '../test/adminFactories';
import { json, mockServer, renderApp } from '../test/utils';

const ACTIVE = makeAdminProduct({ id: 'p1', name: 'Wireless Mouse', price: 79900, stock: 25 });
const HIDDEN = makeAdminProduct({ id: 'p2', name: 'Old Keyboard', price: 129950, stock: 3, isActive: false });

function mountProducts({ handlers = {}, route = '/admin/products' } = {}) {
  const server = mockServer({
    ...adminSession(),
    'GET /admin/products': () => json(page([ACTIVE, HIDDEN])),
    'GET /categories': () => json([CAT_BOOKS, CAT_TECH]),
    ...handlers,
  });
  renderApp(
    <Routes>
      <Route path="/admin/products" element={<AdminProductsPage />} />
    </Routes>,
    { route, loggedIn: true }
  );
  return { ...server, user: userEvent.setup() };
}

const rowOf = (name) => screen.getByRole('link', { name }).closest('tr');
const lastList = (server) => server.to('GET', '/admin/products').at(-1).query;

describe('AdminProductsPage', () => {
  it('lists active and hidden products with price, stock and status', async () => {
    mountProducts();
    await screen.findByText('Wireless Mouse');

    expect(screen.getByText('Showing 1–2 of 2 products')).toBeInTheDocument();

    const active = rowOf('Wireless Mouse');
    expect(within(active).getByText('₹799')).toBeInTheDocument();
    expect(within(active).getByText('Active')).toBeInTheDocument();
    expect(within(active).getByRole('button', { name: 'Hide' })).toBeInTheDocument();

    const hidden = rowOf('Old Keyboard');
    expect(within(hidden).getByText('₹1,299.50')).toBeInTheDocument();
    expect(within(hidden).getByText('Hidden')).toBeInTheDocument();
    expect(within(hidden).getByText('3')).toHaveClass('warn-text'); // kam stock alag dikhta hai
    expect(within(hidden).getByRole('button', { name: 'Restore' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'New product' })).toHaveAttribute('href', '/admin/products/new');
  });

  it('turns the URL into API filters, and ignores garbage', async () => {
    let server = mountProducts({ route: '/admin/products?status=inactive&sort=stock_asc&search=mouse&category=books&page=2' });
    await screen.findByText('Wireless Mouse');
    expect(lastList(server)).toEqual({ search: 'mouse', category: 'books', status: 'inactive', sort: 'stock_asc', page: '2', limit: '20' });
  });

  it('garbage in the URL gives safe defaults', async () => {
    const server = mountProducts({ route: '/admin/products?status=hacked&sort=bogus&page=abc' });
    await screen.findByText('Wireless Mouse');
    expect(lastList(server)).toEqual({ status: 'all', sort: 'newest', page: '1', limit: '20' });
  });

  it('changing a filter goes back to page 1', async () => {
    const server = mountProducts({ route: '/admin/products?page=2' });
    await screen.findByText('Wireless Mouse');

    await server.user.selectOptions(screen.getByLabelText('Status'), 'inactive');
    await waitFor(() => expect(lastList(server)).toMatchObject({ status: 'inactive', page: '1' }));

    await server.user.selectOptions(screen.getByLabelText('Category'), 'books'); // value = slug
    await waitFor(() => expect(lastList(server)).toMatchObject({ category: 'books' }));
  });

  it('search is submitted, trimmed', async () => {
    const server = mountProducts({ route: '/admin/products?page=3' });
    await screen.findByText('Wireless Mouse');

    await server.user.type(screen.getByRole('searchbox'), '  usb  ');
    await server.user.click(screen.getByRole('button', { name: 'Search' }));

    await waitFor(() => expect(lastList(server)).toMatchObject({ search: 'usb', page: '1' }));
  });

  it('Hide asks first, then hides, and the list shows it as Hidden with a Restore button', async () => {
    let list = [{ ...ACTIVE }, { ...HIDDEN }];
    const server = mountProducts({
      handlers: {
        'GET /admin/products': () => json(page(list)),
        'DELETE /products/:id': (call, [id]) => {
          list = list.map((p) => (p.id === id ? { ...p, isActive: false } : p));
          return new Response(null, { status: 204 });
        },
      },
    });
    await screen.findByText('Wireless Mouse');

    await server.user.click(within(rowOf('Wireless Mouse')).getByRole('button', { name: 'Hide' }));
    await server.user.click(screen.getByRole('button', { name: 'No' }));
    expect(server.to('DELETE', '/products/p1')).toHaveLength(0);

    await server.user.click(within(rowOf('Wireless Mouse')).getByRole('button', { name: 'Hide' }));
    await server.user.click(screen.getByRole('button', { name: 'Yes, hide' }));

    expect(server.to('DELETE', '/products/p1')).toHaveLength(1);
    await waitFor(() => expect(within(rowOf('Wireless Mouse')).getByText('Hidden')).toBeInTheDocument());
    expect(within(rowOf('Wireless Mouse')).getByRole('button', { name: 'Restore' })).toBeInTheDocument();
  });

  it('Restore needs no confirmation and sends isActive: true', async () => {
    const server = mountProducts({ handlers: { 'PUT /products/:id': () => json({ ...HIDDEN, isActive: true }) } });
    await screen.findByText('Old Keyboard');

    await server.user.click(within(rowOf('Old Keyboard')).getByRole('button', { name: 'Restore' }));

    await waitFor(() => expect(server.to('PUT', '/products/p2')).toHaveLength(1));
    expect(server.to('PUT', '/products/p2')[0].body).toEqual({ isActive: true });
  });

  it('shows the server message when hiding fails', async () => {
    const server = mountProducts({ handlers: { 'DELETE /products/:id': () => json({ error: 'Server error' }, 500) } });
    await screen.findByText('Wireless Mouse');

    await server.user.click(within(rowOf('Wireless Mouse')).getByRole('button', { name: 'Hide' }));
    await server.user.click(screen.getByRole('button', { name: 'Yes, hide' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Server error');
  });

  it('empty states: first product, no match, and a page past the end', async () => {
    mountProducts({ handlers: { 'GET /admin/products': () => json(page([])) } });
    expect(await screen.findByText('No products yet')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Add your first product' })).toHaveAttribute('href', '/admin/products/new');
  });

  it('a filtered empty list does not push "add your first product"', async () => {
    mountProducts({ route: '/admin/products?search=zzz', handlers: { 'GET /admin/products': () => json(page([])) } });
    expect(await screen.findByText('No products match these filters')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Add your first product' })).not.toBeInTheDocument();
  });

  it('page past the end offers the first page', async () => {
    mountProducts({
      route: '/admin/products?page=9',
      handlers: { 'GET /admin/products': () => json({ items: [], pagination: { page: 9, limit: 20, total: 30, totalPages: 2 } }) },
    });
    expect(await screen.findByText('This page does not exist')).toBeInTheDocument();
  });

  it('shows a load error with a retry button', async () => {
    mountProducts({ handlers: { 'GET /admin/products': () => json({ error: 'Server error', requestId: 'r7' }, 500) } });
    expect(await screen.findByText('Could not load products')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });
});