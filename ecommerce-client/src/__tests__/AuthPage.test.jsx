import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { API_BASE, tokenStore } from '../lib/api';
import AuthPage from '../pages/AuthPage';
import { json, renderApp } from '../test/utils';

const USER = { id: 'u1', name: 'Asha', email: 'asha@example.com', role: 'user' };

function mountAuth(mode, fetchImpl) {
  const fetchMock = vi.fn(fetchImpl);
  vi.stubGlobal('fetch', fetchMock);

  renderApp(
    <Routes>
      <Route path="/login" element={<AuthPage key="login" mode="login" />} />
      <Route path="/signup" element={<AuthPage key="signup" mode="signup" />} />
      <Route path="/" element={<p>Home page</p>} />
    </Routes>,
    { route: `/${mode}` }
  );

  return { fetchMock, user: userEvent.setup() };
}

async function fillSignup(user) {
  await user.type(screen.getByLabelText('Name'), 'Asha');
  await user.type(screen.getByLabelText('Email'), 'asha@example.com');
  await user.type(screen.getByLabelText('Password'), 'Password123');
  await user.click(screen.getByRole('button', { name: 'Create account' }));
}

describe('login', () => {
  it('shows validation errors without calling the server', async () => {
    const { fetchMock, user } = mountAuth('login');

    await user.click(screen.getByRole('button', { name: 'Log in' }));

    expect(await screen.findByText('Enter a valid email address')).toBeInTheDocument();
    expect(screen.getByText('Password is required')).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('stores the token and goes home on success', async () => {
    const { fetchMock, user } = mountAuth('login', async () => json({ token: 'tok123', user: USER }));

    await user.type(screen.getByLabelText('Email'), 'asha@example.com');
    await user.type(screen.getByLabelText('Password'), 'Password123');
    await user.click(screen.getByRole('button', { name: 'Log in' }));

    expect(await screen.findByText('Home page')).toBeInTheDocument();
    expect(tokenStore.get()).toBe('tok123');

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(`${API_BASE}/auth/login`);
    expect(JSON.parse(init.body)).toEqual({ email: 'asha@example.com', password: 'Password123' });
  });

  it('shows the server message and request id for a wrong password', async () => {
    const { user } = mountAuth('login', async () =>
      json({ error: 'Invalid email or password', requestId: 'req-42' }, 401)
    );

    await user.type(screen.getByLabelText('Email'), 'asha@example.com');
    await user.type(screen.getByLabelText('Password'), 'WrongPassword1');
    await user.click(screen.getByRole('button', { name: 'Log in' }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Invalid email or password');
    expect(alert).toHaveTextContent('req-42');
    expect(tokenStore.get()).toBeNull();
  });

  it('sends an already logged-in visitor away from the login page', async () => {
    tokenStore.set('tok');
    mountAuth('login', async () => json({ user: USER }));

    expect(await screen.findByText('Home page')).toBeInTheDocument();
  });
});

describe('signup', () => {
  it('shows field errors that come from the server', async () => {
    const { user } = mountAuth('signup', async () =>
      json({ error: 'Validation failed', details: [{ field: 'name', message: 'Name is too long' }] }, 400)
    );

    await fillSignup(user);

    expect(await screen.findByText('Name is too long')).toBeInTheDocument();
  });

  it('explains a duplicate email in plain words', async () => {
    const { user } = mountAuth('signup', async () =>
      json({ error: 'Duplicate value', details: [{ field: 'email', message: 'already exists' }] }, 409)
    );

    await fillSignup(user);

    expect(
      await screen.findByText('An account with this email already exists. Try logging in.')
    ).toBeInTheDocument();
  });

  it('creates the account and logs in', async () => {
    const { fetchMock, user } = mountAuth('signup', async () => json({ token: 'newtok', user: USER }, 201));

    await fillSignup(user);

    expect(await screen.findByText('Home page')).toBeInTheDocument();
    expect(tokenStore.get()).toBe('newtok');
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({
      name: 'Asha',
      email: 'asha@example.com',
      password: 'Password123',
    });
  });
});