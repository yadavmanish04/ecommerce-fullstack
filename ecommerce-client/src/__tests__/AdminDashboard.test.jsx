import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { presetRange } from '../lib/dates';
import AdminDashboardPage from '../pages/admin/AdminDashboardPage';
import { SALES, adminSession, statsHandlers } from '../test/adminFactories';
import { json, mockServer, renderApp } from '../test/utils';

function mountDashboard(handlers = {}, route = '/admin') {
  const server = mockServer({ ...adminSession(), ...statsHandlers(handlers) });
  renderApp(
    <Routes>
      <Route path="/admin" element={<AdminDashboardPage />} />
    </Routes>,
    { route, loggedIn: true }
  );
  return { ...server, user: userEvent.setup() };
}

const statValue = (label) => screen.getByText(label).nextElementSibling;
const lastQuery = (server, path) => server.to('GET', path).at(-1).query;

describe('AdminDashboardPage: data', () => {
  it('shows the summary numbers in rupees', async () => {
    mountDashboard();
    await screen.findByText('Net revenue');

    expect(statValue('Net revenue')).toHaveTextContent('₹899');
    expect(screen.getByText('Gross ₹1,248 before refunds')).toBeInTheDocument();
    expect(statValue('Paid orders')).toHaveTextContent('4');
    expect(statValue('Average order')).toHaveTextContent('₹224.75');
    expect(statValue('Units sold')).toHaveTextContent('9');
    expect(statValue('Refunded')).toHaveTextContent('₹349');
    expect(screen.getByText('2 orders refunded')).toBeInTheDocument();
    expect(statValue('New customers')).toHaveTextContent('3');
  });

  it('lists every status with its count and a link to the filtered orders', async () => {
    mountDashboard();
    const list = await screen.findByRole('list', { name: 'Orders by status' });

    expect(within(list).getByRole('link', { name: 'Awaiting payment' })).toHaveAttribute('href', '/admin/orders?status=pending_payment');
    const cancelled = within(list).getByRole('link', { name: 'Cancelled' }).closest('li');
    expect(within(cancelled).getByText('3')).toBeInTheDocument();
    expect(within(list).getAllByRole('listitem')).toHaveLength(5);
  });

  it('draws the sales chart with a table for screen readers and a total', async () => {
    mountDashboard();
    const table = await screen.findByRole('table', { name: 'Revenue per day' });

    expect(within(table).getByRole('rowheader', { name: '9 Dec' })).toBeInTheDocument();
    expect(within(table).getByRole('cell', { name: '₹200' })).toBeInTheDocument();
    expect(screen.getByText('₹349 from 2 paid orders')).toBeInTheDocument();
  });

  it('shows top products: links, hidden badge, and no link for a deleted product', async () => {
    mountDashboard();
    const table = await screen.findByRole('table', { name: 'Top products' });

    expect(within(table).getByRole('link', { name: 'Wireless Mouse' })).toHaveAttribute('href', '/admin/products/p1');
    const gadget = within(table).getByRole('link', { name: 'Old Gadget' }).closest('tr');
    expect(within(gadget).getByText('Hidden')).toBeInTheDocument();
    expect(within(table).getByText('Ghost product')).toBeInTheDocument();
    expect(within(table).queryByRole('link', { name: 'Ghost product' })).not.toBeInTheDocument();
  });

  it('shows low stock with an out-of-stock badge and a link to see them all', async () => {
    mountDashboard();
    const table = await screen.findByRole('table', { name: 'Low stock' });

    const webcam = within(table).getByRole('link', { name: 'Full HD Webcam' }).closest('tr');
    expect(within(webcam).getByText('Out of stock')).toBeInTheDocument();
    const hub = within(table).getByRole('link', { name: 'USB-C Hub' }).closest('tr');
    expect(within(hub).getByText('3')).toBeInTheDocument();

    expect(screen.getByText(/12 products at or below 5/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'See all by lowest stock' })).toHaveAttribute('href', '/admin/products?sort=stock_asc');
  });

  it('an empty chart says so', async () => {
    mountDashboard({
      'GET /admin/stats/sales': () => json({ ...SALES, series: SALES.series.map((s) => ({ ...s, revenue: 0, orders: 0 })), totals: { revenue: 0, orders: 0 } }),
    });
    expect(await screen.findByText('No sales in this period.')).toBeInTheDocument();
  });

  it('one failing section does not take the others down', async () => {
    mountDashboard({ 'GET /admin/stats/sales': () => json({ error: 'Server error', requestId: 'r1' }, 500) });

    expect(await screen.findByText('Could not load sales')).toBeInTheDocument();
    expect(await screen.findByText('Net revenue')).toBeInTheDocument();
    expect(await screen.findByRole('table', { name: 'Top products' })).toBeInTheDocument();
  });
});

describe('AdminDashboardPage: date range', () => {
  it('starts with the last 30 days', async () => {
    const server = mountDashboard();
    await screen.findByText('Net revenue');

    expect(lastQuery(server, '/admin/stats/overview')).toEqual(presetRange('30d'));
    expect(screen.getByRole('button', { name: 'Last 30 days' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('a preset reloads every section for the new range', async () => {
    const server = mountDashboard();
    await screen.findByText('Net revenue');

    await server.user.click(screen.getByRole('button', { name: 'Last 7 days' }));

    const expected = presetRange('7d');
    await waitFor(() => expect(lastQuery(server, '/admin/stats/overview')).toEqual(expected));
    await waitFor(() => expect(lastQuery(server, '/admin/stats/sales')).toMatchObject(expected));
    await waitFor(() => expect(lastQuery(server, '/admin/stats/top-products')).toMatchObject(expected));
    expect(screen.getByRole('button', { name: 'Last 7 days' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('a custom range is applied, and shown in the heading', async () => {
    const server = mountDashboard();
    await screen.findByText('Net revenue');

    fireEvent.change(screen.getByLabelText('From'), { target: { value: '2026-12-01' } });
    fireEvent.change(screen.getByLabelText('To'), { target: { value: '2026-12-07' } });
    await server.user.click(screen.getByRole('button', { name: 'Apply' }));

    await waitFor(() => expect(lastQuery(server, '/admin/stats/overview')).toEqual({ from: '2026-12-01', to: '2026-12-07' }));
    expect(screen.getByText('1 Dec 2026 to 7 Dec 2026 (7 days)')).toBeInTheDocument();
  });

  it.each([
    ['2026-12-10', '2026-12-01', 'The start date must not be after the end date'],
    ['', '2026-12-01', 'Choose both dates'],
    ['2024-01-01', '2026-12-01', 'Choose a range of at most 366 days'],
  ])('a bad custom range (%s to %s) is refused without a request', async (from, to, message) => {
    const server = mountDashboard();
    await screen.findByText('Net revenue');
    const before = server.to('GET', '/admin/stats/overview').length;

    fireEvent.change(screen.getByLabelText('From'), { target: { value: from } });
    fireEvent.change(screen.getByLabelText('To'), { target: { value: to } });
    await server.user.click(screen.getByRole('button', { name: 'Apply' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(message);
    expect(server.to('GET', '/admin/stats/overview')).toHaveLength(before);
  });

  it('reads the range from the URL, uses monthly buckets for a long one, and ignores garbage', async () => {
    let server = mountDashboard({}, '/admin?from=2026-01-01&to=2026-12-10');
    await screen.findByText('Net revenue');
    expect(lastQuery(server, '/admin/stats/sales')).toEqual({ from: '2026-01-01', to: '2026-12-10', interval: 'month' });
    expect(await screen.findByRole('table', { name: 'Revenue per month' })).toBeInTheDocument();
  });

  it('garbage in the URL falls back to the last 30 days', async () => {
    const server = mountDashboard({}, '/admin?from=abc&to=2026-12-10');
    await screen.findByText('Net revenue');
    expect(lastQuery(server, '/admin/stats/overview')).toEqual(presetRange('30d'));
  });
});

describe('AdminDashboardPage: switches', () => {
  it('ranks top products by units on request', async () => {
    const server = mountDashboard();
    await screen.findByRole('table', { name: 'Top products' });
    expect(lastQuery(server, '/admin/stats/top-products').by).toBe('revenue');

    await server.user.click(screen.getByRole('button', { name: 'By units' }));
    await waitFor(() => expect(lastQuery(server, '/admin/stats/top-products').by).toBe('units'));
  });

  it('changes the low-stock threshold', async () => {
    const server = mountDashboard();
    await screen.findByRole('table', { name: 'Low stock' });
    expect(lastQuery(server, '/admin/stats/low-stock').threshold).toBe('5');

    await server.user.selectOptions(screen.getByLabelText('Show products with stock'), '0');
    await waitFor(() => expect(lastQuery(server, '/admin/stats/low-stock').threshold).toBe('0'));
  });
});