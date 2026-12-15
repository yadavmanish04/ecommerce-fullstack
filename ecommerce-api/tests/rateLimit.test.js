Object.assign(process.env, {
  RATE_LIMIT_ENABLED: 'true',
  RATE_LIMIT_API_MAX: '60',
  RATE_LIMIT_AUTH_MAX: '6',
  RATE_LIMIT_LOGIN_FAIL_MAX: '3',
  RATE_LIMIT_CHECKOUT_MAX: '3',
});

const { connect, disconnect } = require('./helpers/db');
const h = require('./helpers/api');

const { api } = h;

beforeAll(async () => {
  await connect();
});
afterAll(disconnect);

const login = (email, password) => api().post('/api/v1/auth/login').send({ email, password });

// Is file ke tests ek ke baad ek chalte hain aur counters share karte hain, isliye order maayne rakhta hai.
describe('rate limits', () => {
  test('3 failed logins lock that email (even with the right password), other emails keep working', async () => {
    const victim = await h.directUser('victim');
    const other = await h.directUser('other');

    for (let i = 0; i < 3; i++) {
      expect((await login(victim.email, 'wrong-password')).status).toBe(401);
    }

    const locked = await login(victim.email, h.PASSWORD);
    expect(locked.status).toBe(429);
    expect(Number(locked.headers['retry-after'])).toBeGreaterThan(0);
    expect(locked.body.error).toMatch(/too many/i);
    expect(locked.body.requestId).toBeDefined();

    expect((await login(other.email, h.PASSWORD)).status).toBe(200);
  });

  test('login/signup are also limited for the whole IP', async () => {
    let blockedAt = null;
    for (let i = 1; i <= 10 && blockedAt === null; i++) {
      const res = await login(`nobody${i}@example.com`, 'x');
      if (res.status === 429) blockedAt = i;
    }
    expect(blockedAt).not.toBeNull();
    expect(blockedAt).toBeLessThanOrEqual(3);
  });

  test('checkout actions are limited per user, not per IP', async () => {
    const heavy = await h.directUser('heavy');
    const calm = await h.directUser('calm');

    for (let i = 0; i < 3; i++) {
      expect((await h.placeOrder(heavy)).status).toBe(400); // khali cart, par gina jata hai
    }
    expect((await h.placeOrder(heavy)).status).toBe(429);
    expect((await h.placeOrder(calm)).status).toBe(400);   // doosre user par asar nahi
  });

  test('responses carry the RateLimit headers', async () => {
    const res = await api().get('/api/v1/auth/me');
    expect(res.headers['ratelimit-limit']).toBe('60');
    expect(Number(res.headers['ratelimit-remaining'])).toBeLessThan(60);
  });

  test('the global limit stops a flood, but /health and the webhook are exempt', async () => {
    let blocked = null;
    for (let i = 0; i < 100 && !blocked; i++) {
      const res = await api().get('/api/v1/auth/me'); // 401, par DB ke bina tez
      if (res.status === 429) blocked = res;
    }

    expect(blocked).not.toBeNull();
    expect(blocked.body.error).toMatch(/too many/i);
    expect(blocked.headers['retry-after']).toBeDefined();

    expect((await api().get('/health')).status).toBe(200);
    const hook = await api().post('/api/v1/payments/webhook').set('Content-Type', 'application/json').send('{}');
    expect(hook.status).toBe(400); // 429 nahi: Razorpay ke retries rukne nahi chahiye
  });
});