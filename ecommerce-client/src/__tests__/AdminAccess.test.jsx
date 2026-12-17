import { screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import App from '../App';
import { adminSession, statsHandlers } from '../test/adminFactories';
import { json, makeCart, mockServer, renderApp } from '../test/utils';

const base = (extra = {}) => ({ 'GET /cart': () => json(makeCart([])), ...extra });
const adminCalls = (server) => server.calls.filter((c) => c.path.startsWith('/admin'));

describe('admin access', () => {
  it('sends a visitor who is not logged in to the login page', async () => {
    const server = mockServer(base());
    renderApp(<App />, { route: '/admin' });

    expect(await screen.findByRole('heading', { name: 'Log in' })).toBeInTheDocument();
    expect(adminCalls(server)).toHaveLength(0);
  });

  it('shows "Access denied" to a normal user and never calls an admin API', async () => {
    const server = mockServer(base()); // /auth/me = normal user
    renderApp(<App />, { route: '/admin', loggedIn: true });

    expect(await screen.findByRole('heading', { name: 'Access denied' })).toBeInTheDocument();
    expect(adminCalls(server)).toHaveLength(0);
    expect(screen.queryByRole('link', { name: 'Admin' })).not.toBeInTheDocument();
  });

  it('a normal user does not get the Admin link in the header', async () => {
    mockServer(base());
    renderApp(<App />, { route: '/account', loggedIn: true });

    expect(await screen.findByRole('heading', { name: 'My account' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Admin' })).not.toBeInTheDocument();
  });

  it('lets an admin in: dashboard, side menu and the header link', async () => {
    mockServer(base({ ...adminSession(), ...statsHandlers() }));
    renderApp(<App />, { route: '/admin', loggedIn: true });

    expect(await screen.findByRole('heading', { name: 'Dashboard' })).toBeInTheDocument();

    const menu = screen.getByRole('navigation', { name: 'Admin' });
    for (const name of ['Dashboard', 'Products', 'Categories', 'Orders']) {
      expect(within(menu).getByRole('link', { name })).toBeInTheDocument();
    }
    expect(screen.getByRole('link', { name: 'Admin' })).toBeInTheDocument();
  });
});