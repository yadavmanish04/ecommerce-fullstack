const { connect, disconnect } = require('./helpers/db');
const { api, directUser, uid, PASSWORD, ZERO_ID } = require('./helpers/api');
const Product = require('../src/models/Product');
const User = require('../src/models/User');

let user;

beforeAll(async () => {
  await connect();
  user = await directUser();
});
afterAll(disconnect);

describe('security headers', () => {
  test('helmet headers are on and the server does not announce Express', async () => {
    const res = await api().get('/health');
    expect(res.status).toBe(200);
    expect(res.headers['x-powered-by']).toBeUndefined();
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['strict-transport-security']).toBeDefined();
    expect(res.headers['content-security-policy']).toBeDefined();
  });

  test.each(['/api/v1/auth/me', '/api/v1/cart', '/api/v1/orders', '/api/v1/payments/create'])(
    'private route %s is never cached',
    async (url) => {
      expect((await api().get(url)).headers['cache-control']).toBe('no-store');
    }
  );
});

describe('CORS', () => {
  test('the allowed frontend passes the preflight, with our custom header', async () => {
    const res = await api()
      .options('/api/v1/orders')
      .set('Origin', 'http://localhost:5173')
      .set('Access-Control-Request-Method', 'POST')
      .set('Access-Control-Request-Headers', 'content-type,authorization,idempotency-key');

    expect(res.status).toBe(204);
    expect(res.headers['access-control-allow-origin']).toBe('http://localhost:5173');
    expect(res.headers['access-control-allow-headers']).toMatch(/Idempotency-Key/i);
    expect(res.headers['access-control-allow-methods']).toMatch(/PATCH/);
  });

  test('another website gets no CORS permission', async () => {
    const pre = await api()
      .options('/api/v1/orders')
      .set('Origin', 'https://evil.example')
      .set('Access-Control-Request-Method', 'POST');
    const get = await api().get('/api/v1/categories').set('Origin', 'https://evil.example');

    expect(pre.headers['access-control-allow-origin']).toBeUndefined();
    expect(get.headers['access-control-allow-origin']).toBeUndefined();
  });

  test('the browser may read the headers the frontend needs', async () => {
    const res = await api().get('/api/v1/categories').set('Origin', 'http://localhost:5173');
    expect(res.headers['access-control-expose-headers']).toMatch(/Idempotent-Replayed/);
    expect(res.headers['access-control-expose-headers']).toMatch(/Retry-After/);
  });
});

describe('request ids and error responses', () => {
  test('every response has a request id; a clean client id is kept, a dirty one is replaced', async () => {
    const a = await api().get('/api/v1/categories');
    expect(a.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);

    const kept = await api().get('/api/v1/categories').set('X-Request-Id', 'my-trace-id-123');
    expect(kept.headers['x-request-id']).toBe('my-trace-id-123');

    const dirty = await api().get('/api/v1/categories').set('X-Request-Id', 'bad id with spaces!');
    expect(dirty.headers['x-request-id']).not.toBe('bad id with spaces!');
  });

  test('errors carry the same request id the header has', async () => {
    const res = await api().get('/no/such/route');
    expect(res.status).toBe(404);
    expect(res.body.requestId).toBe(res.headers['x-request-id']);
  });

  test('a server crash never leaks internals', async () => {
    jest.spyOn(Product, 'find').mockImplementation(() => {
      throw new Error('boom mongodb+srv://user:pass@host/db');
    });

    const res = await api().get('/api/v1/products');
    expect(res.status).toBe(500);
    expect(res.body.error).toBe('Server error');
    expect(res.body.requestId).toBeDefined();
    expect(res.body.stack).toBeUndefined();
    expect(JSON.stringify(res.body)).not.toMatch(/boom|mongodb\+srv/);
  });
});

describe('hostile input', () => {
  test('a body above 10 KB is refused (413)', async () => {
    const res = await api().post('/api/v1/auth/login').send({ email: 'a@b.co', password: 'x'.repeat(20000) });
    expect(res.status).toBe(413);
  });

  test('broken JSON is a clean 400', async () => {
    const res = await api().post('/api/v1/auth/login').set('Content-Type', 'application/json').send('{"email":');
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('Invalid JSON');
  });

  test('operators in the body are refused', async () => {
    const res = await api().post('/api/v1/auth/login').send({ email: { $ne: null }, password: { $ne: null } });
    expect(res.status).toBe(400);
    expect((await api().post('/api/v1/auth/signup').send({ $where: '1' })).status).toBe(400);
  });

  test('__proto__ in a body is refused and creates nothing', async () => {
    const email = `proto_${uid()}@example.com`;
    const raw = `{"name":"x","email":"${email}","password":"${PASSWORD}","__proto__":{"role":"admin"}}`;
    const res = await api().post('/api/v1/auth/signup').set('Content-Type', 'application/json').send(raw);

    expect(res.status).toBe(400);
    expect(await User.findOne({ email })).toBeNull();
  });

  test('operators in the query string are refused, but a nested-looking key is harmless', async () => {
    expect((await api().get('/api/v1/products?$where=1')).status).toBe(400);

    const harmless = await api().get('/api/v1/products?search[$ne]=zzz');
    expect(harmless.status).toBe(200); // simple parser: ye sirf ek lamba key naam hai, filter nahi banta
    expect(Array.isArray(harmless.body.items)).toBe(true);
  });

  test('a repeated query parameter (parameter pollution) is a 400', async () => {
    expect((await api().get('/api/v1/products?page=1&page=2')).status).toBe(400);
  });
});

describe('every protected route is really protected', () => {
  const ID = ZERO_ID;

  const PROTECTED = [
    ['get', '/api/v1/auth/me'],
    ['get', '/api/v1/cart'],
    ['delete', '/api/v1/cart'],
    ['post', '/api/v1/cart/items'],
    ['patch', `/api/v1/cart/items/${ID}`],
    ['delete', `/api/v1/cart/items/${ID}`],
    ['get', '/api/v1/orders'],
    ['post', '/api/v1/orders'],
    ['get', `/api/v1/orders/${ID}`],
    ['post', `/api/v1/orders/${ID}/cancel`],
    ['post', '/api/v1/payments/create'],
    ['post', '/api/v1/payments/verify'],
  ];

  const ADMIN_ONLY = [
    ['post', '/api/v1/categories'],
    ['put', `/api/v1/categories/${ID}`],
    ['delete', `/api/v1/categories/${ID}`],
    ['post', '/api/v1/products'],
    ['put', `/api/v1/products/${ID}`],
    ['delete', `/api/v1/products/${ID}`],
    ['post', `/api/v1/products/${ID}/images`],
    ['delete', `/api/v1/products/${ID}/images/${ID}`],
    ['get', '/api/v1/admin/ping'],
    ['get', '/api/v1/admin/orders'],
    ['get', `/api/v1/admin/orders/${ID}`],
    ['patch', `/api/v1/admin/orders/${ID}/status`],
    ['post', `/api/v1/admin/orders/${ID}/refund/retry`],
    ['get', '/api/v1/admin/stats/overview'],
    ['get', '/api/v1/admin/stats/sales'],
    ['get', '/api/v1/admin/stats/top-products'],
    ['get', '/api/v1/admin/stats/low-stock'],
    ['get', '/api/v1/admin/products'],
    ['get', `/api/v1/admin/products/${ID}`],
    ['get', '/api/v1/admin/debug/ip'],
  ];

  test.each(PROTECTED)('%s %s needs a login (401)', async (method, url) => {
    expect((await api()[method](url)).status).toBe(401);
  });

  test.each(ADMIN_ONLY)('%s %s: no token is 401, a normal user is 403', async (method, url) => {
    expect((await api()[method](url)).status).toBe(401);
    expect((await api()[method](url).set(user.auth)).status).toBe(403);
  });

  test('the public routes stay public, and the webhook demands a signature', async () => {
    expect((await api().get('/health')).status).toBe(200);
    expect((await api().get('/api/v1/products')).status).toBe(200);
    expect((await api().get('/api/v1/categories')).status).toBe(200);

    const hook = await api().post('/api/v1/payments/webhook').set('Content-Type', 'application/json').send('{}');
    expect(hook.status).toBe(400);
  });
});