import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import ProductsPage from '../pages/ProductsPage';
import { json, renderApp } from '../test/utils';

const CATEGORIES = [
  { id: 'c1', name: 'Electronics', slug: 'electronics' },
  { id: 'c2', name: 'Books', slug: 'books' },
];

const EMPTY = { items: [], pagination: { page: 1, limit: 12, total: 0, totalPages: 0 } };

const PAGE_2 = {
  items: [
    { id: 'p1', name: 'Wireless Mouse', slug: 'wireless-mouse', price: 79900, stock: 25, images: [], category: CATEGORIES[0] },
    { id: 'p2', name: 'USB-C Hub', slug: 'usb-c-hub', price: 129950, stock: 3, images: [], category: CATEGORIES[0] },
  ],
  pagination: { page: 2, limit: 12, total: 14, totalPages: 2 },
};

function mountProducts({ route = '/products', products = EMPTY, status = 200 } = {}) {
  const fetchMock = vi.fn(async (input) => {
    const { pathname } = new URL(String(input));
    if (pathname.endsWith('/categories')) return json(CATEGORIES);
    if (pathname.endsWith('/products')) return json(products, status);
    return json({ error: 'Not found' }, 404);
  });
  vi.stubGlobal('fetch', fetchMock);

  renderApp(<ProductsPage />, { route });

  const productCalls = () =>
    fetchMock.mock.calls.map(([u]) => new URL(String(u))).filter((u) => u.pathname.endsWith('/products'));

  return { productCalls, user: userEvent.setup() };
}

describe('ProductsPage', () => {
  it('reads filters from the URL, asks the API for them and renders the result', async () => {
    const { productCalls } = mountProducts({ route: '/products?category=electronics&page=2', products: PAGE_2 });

    expect(await screen.findByText('Wireless Mouse')).toBeInTheDocument();
    expect(screen.getByText('₹799')).toBeInTheDocument();
    expect(screen.getByText('₹1,299.50')).toBeInTheDocument();
    expect(screen.getByText('Only 3 left')).toBeInTheDocument();
    expect(screen.getByText('Showing 13–14 of 14 products')).toBeInTheDocument();
    expect(await screen.findByRole('heading', { level: 1, name: 'Electronics' })).toBeInTheDocument();

    expect(Object.fromEntries(productCalls()[0].searchParams)).toMatchObject({
      category: 'electronics',
      page: '2',
      limit: '12',
      sort: 'newest',
    });

    // Previous link: page 1 ban jata hai to URL se page hat jata hai, category bachi rehti hai
    expect(screen.getByRole('link', { name: 'Previous' })).toHaveAttribute(
      'href',
      '/products?category=electronics'
    );
  });

  it('changing the sort order goes back to page 1', async () => {
    const { productCalls, user } = mountProducts({ route: '/products?page=2', products: PAGE_2 });
    await screen.findByText('Wireless Mouse');

    await user.selectOptions(screen.getByLabelText('Sort by'), 'price_asc');

    await waitFor(() => {
      const last = productCalls().at(-1).searchParams;
      expect(last.get('sort')).toBe('price_asc');
      expect(last.get('page')).toBe('1');
    });
  });

  it('submitting a search trims it and goes back to page 1', async () => {
    const { productCalls, user } = mountProducts({ route: '/products?page=3' });

    await user.type(screen.getByRole('searchbox'), '  usb  ');
    await user.click(screen.getByRole('button', { name: 'Search' }));

    await waitFor(() => {
      const last = productCalls().at(-1).searchParams;
      expect(last.get('search')).toBe('usb');
      expect(last.get('page')).toBe('1');
    });
  });

  it('sends the price filter to the API in paise', async () => {
    const { productCalls, user } = mountProducts();

    await user.type(screen.getByLabelText('Min'), '100');
    await user.type(screen.getByLabelText('Max'), '500.50');
    await user.click(screen.getByRole('button', { name: 'Apply' }));

    await waitFor(() => {
      const last = productCalls().at(-1).searchParams;
      expect(last.get('minPrice')).toBe('10000');
      expect(last.get('maxPrice')).toBe('50050');
    });
  });

  it('refuses a minimum above the maximum without changing the URL', async () => {
    const { productCalls, user } = mountProducts();
    await screen.findByText('No products found');
    const before = productCalls().length;

    await user.type(screen.getByLabelText('Min'), '500');
    await user.type(screen.getByLabelText('Max'), '100');
    await user.click(screen.getByRole('button', { name: 'Apply' }));

    expect(await screen.findByText('Minimum cannot be greater than maximum')).toBeInTheDocument();
    expect(productCalls()).toHaveLength(before);
  });

  it('shows an empty state with a way to clear the filters', async () => {
    mountProducts({ route: '/products?search=zzz' });

    expect(await screen.findByText('No products found')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Clear filters' })).toHaveAttribute('href', '/products');
  });

  it('handles a page that is beyond the last one', async () => {
    mountProducts({
      route: '/products?page=9',
      products: { items: [], pagination: { page: 9, limit: 12, total: 14, totalPages: 2 } },
    });

    expect(await screen.findByText('This page does not exist')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Go to the first page' })).toBeInTheDocument();
  });

  it('shows the server error and a retry button', async () => {
    mountProducts({ products: { error: 'Server error', requestId: 'req-9' }, status: 500 });

    expect(await screen.findByText('Could not load products')).toBeInTheDocument();
    expect(screen.getByText('Server error')).toBeInTheDocument();
    expect(screen.getByText(/req-9/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });

  it('survives a garbage URL by falling back to safe defaults', async () => {
    const { productCalls } = mountProducts({ route: '/products?page=abc&sort=bogus&min=-5' });
    await screen.findByText('No products found');

    expect(Object.fromEntries(productCalls()[0].searchParams)).toEqual({
      sort: 'newest',
      page: '1',
      limit: '12',
    });
  });
});