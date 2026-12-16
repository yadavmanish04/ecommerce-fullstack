import { beforeEach, describe, expect, it, vi } from 'vitest';
import { API_BASE, ApiError, api, setUnauthorizedHandler, tokenStore } from '../lib/api';
import { json } from '../test/utils';

let fetchMock;

beforeEach(() => {
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
  setUnauthorizedHandler(null);
});

describe('requests', () => {
  it('public GET: right URL, and no token even when logged in (no CORS preflight)', async () => {
    tokenStore.set('secret-token');
    fetchMock.mockResolvedValue(json({ items: [] }));

    await api.products(new URLSearchParams('page=2'));

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(`${API_BASE}/products?page=2`);
    expect(init.method).toBe('GET');
    expect(init.headers.Authorization).toBeUndefined();
  });

  it('private GET carries the Bearer token', async () => {
    tokenStore.set('abc');
    fetchMock.mockResolvedValue(json({ user: {} }));

    await api.me();
    expect(fetchMock.mock.calls[0][1].headers.Authorization).toBe('Bearer abc');
  });

  it('POST sends JSON', async () => {
    fetchMock.mockResolvedValue(json({ token: 't', user: {} }));

    await api.login({ email: 'a@b.co', password: 'x' });

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(`${API_BASE}/auth/login`);
    expect(init.method).toBe('POST');
    expect(init.headers['Content-Type']).toBe('application/json');
    expect(JSON.parse(init.body)).toEqual({ email: 'a@b.co', password: 'x' });
  });

  it('encodes the slug in the path', async () => {
    fetchMock.mockResolvedValue(json({}));
    await api.product('a b/c');
    expect(fetchMock.mock.calls[0][0]).toBe(`${API_BASE}/products/a%20b%2Fc`);
  });

  it('204 returns null', async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 204 }));
    await expect(api.me()).resolves.toBeNull();
  });
});

describe('errors', () => {
  it('non-2xx becomes an ApiError with status, details and request id', async () => {
    const body = {
      error: 'Validation failed',
      details: [{ field: 'email', message: 'bad' }],
      requestId: 'r1',
    };
    fetchMock.mockResolvedValue(json(body, 400));

    const err = await api.signup({}).catch((e) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err).toMatchObject({ status: 400, message: 'Validation failed', details: body.details, requestId: 'r1' });
  });

  it('reads Retry-After on 429', async () => {
    fetchMock.mockResolvedValue(json({ error: 'Too many requests' }, 429, { 'Retry-After': '30' }));
    const err = await api.login({}).catch((e) => e);
    expect(err.retryAfter).toBe(30);
  });

  it('a non-JSON error body still gives a useful message', async () => {
    fetchMock.mockResolvedValue(new Response('<html>Bad gateway</html>', { status: 502 }));
    const err = await api.categories().catch((e) => e);
    expect(err).toMatchObject({ status: 502, message: 'Request failed (502)' });
  });

  it('a network failure is an ApiError with status 0', async () => {
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));
    const err = await api.categories().catch((e) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err.isNetwork).toBe(true);
  });

  it('an abort is passed through, not turned into an ApiError', async () => {
    fetchMock.mockRejectedValue(Object.assign(new Error('aborted'), { name: 'AbortError' }));
    const err = await api.categories().catch((e) => e);
    expect(err.name).toBe('AbortError');
    expect(err).not.toBeInstanceOf(ApiError);
  });
});

describe('401 handling', () => {
  it('calls the unauthorized handler when a request that carried a token gets 401', async () => {
    tokenStore.set('old');
    const handler = vi.fn();
    setUnauthorizedHandler(handler);
    fetchMock.mockResolvedValue(json({ error: 'Invalid or expired token' }, 401));

    await expect(api.me()).rejects.toBeInstanceOf(ApiError);
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it('a wrong password (401 without a token) does not log anyone out', async () => {
    const handler = vi.fn();
    setUnauthorizedHandler(handler);
    fetchMock.mockResolvedValue(json({ error: 'Invalid email or password' }, 401));

    await expect(api.login({})).rejects.toBeInstanceOf(ApiError);
    expect(handler).not.toHaveBeenCalled();
  });
});

describe('tokenStore', () => {
  it('stores and clears', () => {
    tokenStore.set('x');
    expect(tokenStore.get()).toBe('x');
    tokenStore.clear();
    expect(tokenStore.get()).toBeNull();
  });

  it('still works in memory when localStorage refuses writes', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('denied');
    });
    tokenStore.set('mem');
    expect(tokenStore.get()).toBe('mem');
  });
});