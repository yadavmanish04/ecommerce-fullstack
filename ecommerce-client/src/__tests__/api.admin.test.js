import { beforeEach, describe, expect, it, vi } from 'vitest';
import { API_BASE, ApiError, api, setUnauthorizedHandler, tokenStore } from '../lib/api';
import { FakeXHR } from '../test/fakeXhr';
import { json } from '../test/utils';

let fetchMock;
const last = () => {
  const [url, init] = fetchMock.mock.calls.at(-1);
  return { url, init, body: init.body ? JSON.parse(init.body) : undefined };
};
const png = (name = 'a.png') => new File(['x'], name, { type: 'image/png' });

beforeEach(() => {
  fetchMock = vi.fn(async () => json({})); // har call par NAYA Response
  vi.stubGlobal('fetch', fetchMock);
  FakeXHR.install();
  setUnauthorizedHandler(null);
  tokenStore.set('tok');
});

describe('admin API calls', () => {
  it('products and one product (ids are encoded, token is sent)', async () => {
    await api.admin.products(new URLSearchParams('status=inactive'));
    expect(last().url).toBe(`${API_BASE}/admin/products?status=inactive`);
    expect(last().init.headers.Authorization).toBe('Bearer tok');

    await api.admin.product('a/b');
    expect(last().url).toBe(`${API_BASE}/admin/products/a%2Fb`);
  });

  it('create, update, hide and delete an image', async () => {
    await api.admin.createProduct({ name: 'X' });
    expect(last()).toMatchObject({ url: `${API_BASE}/products`, body: { name: 'X' } });
    expect(last().init.method).toBe('POST');

    await api.admin.updateProduct('p1', { price: 500 });
    expect(last().url).toBe(`${API_BASE}/products/p1`);
    expect(last().init.method).toBe('PUT');
    expect(last().body).toEqual({ price: 500 });

    await api.admin.deleteProduct('p1');
    expect(last().init.method).toBe('DELETE');

    await api.admin.deleteImage('p1', 'i1');
    expect(last().url).toBe(`${API_BASE}/products/p1/images/i1`);
    expect(last().init.method).toBe('DELETE');
  });

  it('categories', async () => {
    await api.admin.createCategory({ name: 'Toys' });
    expect(last().url).toBe(`${API_BASE}/categories`);
    await api.admin.updateCategory('c1', { name: 'Games' });
    expect(last().url).toBe(`${API_BASE}/categories/c1`);
    expect(last().init.method).toBe('PUT');
    await api.admin.deleteCategory('c1');
    expect(last().init.method).toBe('DELETE');
  });

  it('orders: status change and refund retry', async () => {
    await api.admin.orders(new URLSearchParams('status=paid'));
    expect(last().url).toBe(`${API_BASE}/admin/orders?status=paid`);

    await api.admin.setOrderStatus('o1', 'shipped');
    expect(last().url).toBe(`${API_BASE}/admin/orders/o1/status`);
    expect(last().init.method).toBe('PATCH');
    expect(last().body).toEqual({ status: 'shipped' });

    await api.admin.retryRefund('o1');
    expect(last().url).toBe(`${API_BASE}/admin/orders/o1/refund/retry`);
    expect(last().init.method).toBe('POST');
  });

  it('stats', async () => {
    const q = new URLSearchParams('from=2026-12-01&to=2026-12-07');
    for (const [fn, path] of [
      [api.admin.overview, 'overview'],
      [api.admin.sales, 'sales'],
      [api.admin.topProducts, 'top-products'],
      [api.admin.lowStock, 'low-stock'],
    ]) {
      await fn(q);
      expect(last().url).toBe(`${API_BASE}/admin/stats/${path}?from=2026-12-01&to=2026-12-07`);
    }
  });
});

describe('image upload (XMLHttpRequest)', () => {
  const start = (files = [png()], opts = {}) => {
    const promise = api.admin.uploadImages('p1', files, opts);
    return { promise, xhr: FakeXHR.instances[0] }; // XHR promise ke andar turant ban jata hai
  };

  it('sends multipart under the "images" field, with the token but WITHOUT a Content-Type header', async () => {
    const { promise, xhr } = start([png('a.png'), png('b.png')]);

    expect(xhr.method).toBe('POST');
    expect(xhr.url).toBe(`${API_BASE}/products/p1/images`);
    expect(xhr.body).toBeInstanceOf(FormData);
    expect(xhr.body.getAll('images').map((f) => f.name)).toEqual(['a.png', 'b.png']);
    expect(xhr.headers.Authorization).toBe('Bearer tok');
    expect(xhr.headers['Content-Type']).toBeUndefined(); // boundary browser khud lagata hai

    xhr.respond(201, { id: 'p1', images: [] });
    await expect(promise).resolves.toEqual({ id: 'p1', images: [] });
  });

  it('reports progress as a percentage', async () => {
    const onProgress = vi.fn();
    const { promise, xhr } = start([png()], { onProgress });

    xhr.progress(25, 100);
    xhr.progress(1, 3);
    xhr.upload.onprogress({ lengthComputable: false, loaded: 5, total: 0 }); // total pata nahi: ignore
    expect(onProgress.mock.calls).toEqual([[25], [33]]);

    xhr.respond(201, {});
    await promise;
  });

  it('a refusal becomes an ApiError with status, message and request id', async () => {
    const { promise, xhr } = start();
    xhr.respond(413, { error: 'File too large (max 5 MB per image)', requestId: 'r1' });

    await expect(promise).rejects.toMatchObject({ status: 413, message: 'File too large (max 5 MB per image)', requestId: 'r1' });
  });

  it('non-JSON errors and Retry-After', async () => {
    let { promise, xhr } = start();
    xhr.respond(502, '<html>Bad gateway</html>');
    await expect(promise).rejects.toMatchObject({ status: 502, message: 'Upload failed (502)' });

    ({ promise, xhr } = start());
    xhr.respond(429, { error: 'Too many requests' }, { 'Retry-After': '30' });
    await expect(promise).rejects.toMatchObject({ status: 429, retryAfter: 30 });
  });

  it('network failure and timeout are ApiErrors with status 0', async () => {
    let { promise, xhr } = start();
    xhr.fail();
    const err = await promise.catch((e) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err.isNetwork).toBe(true);

    ({ promise, xhr } = start());
    xhr.timeout();
    await expect(promise).rejects.toMatchObject({ status: 0, message: expect.stringMatching(/too long/) });
  });

  it('can be cancelled with an AbortSignal, and a pre-cancelled signal never starts', async () => {
    const controller = new AbortController();
    const { promise, xhr } = start([png()], { signal: controller.signal });
    controller.abort();

    expect(xhr.aborted).toBe(true);
    await expect(promise).rejects.toMatchObject({ name: 'AbortError' });

    FakeXHR.install();
    const already = new AbortController();
    already.abort();
    await expect(api.admin.uploadImages('p1', [png()], { signal: already.signal })).rejects.toMatchObject({ name: 'AbortError' });
    expect(FakeXHR.instances).toHaveLength(0);
  });

  it('a 401 logs out (the session expired)', async () => {
    const handler = vi.fn();
    setUnauthorizedHandler(handler);

    const { promise, xhr } = start();
    xhr.respond(401, { error: 'Invalid or expired token' });

    await expect(promise).rejects.toMatchObject({ status: 401 });
    expect(handler).toHaveBeenCalledTimes(1);
  });
});