const crypto = require('crypto');
const pino = require('pino');
const { TTLCache } = require('../src/utils/ttlCache');
const { parseISTDay, formatISTDay, resolveRange, listBuckets } = require('../src/utils/dates');
const { slugify } = require('../src/utils/slugify');
const escapeRegex = require('../src/utils/escapeRegex');
const { verifyPaymentSignature, verifyWebhookSignature } = require('../src/utils/signature');
const { findUnsafeKey } = require('../src/middleware/rejectUnsafeKeys');
const { REDACT_PATHS } = require('../src/config/logger');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const statusOf = (fn) => {
  try {
    fn();
    return null;
  } catch (e) {
    return e.status;
  }
};

describe('dates (IST)', () => {
  test('parses and formats a leap day', () => {
    expect(formatISTDay(parseISTDay('2024-02-29'))).toBe('2024-02-29');
  });

  test('IST midnight is 18:30 UTC of the previous day', () => {
    expect(parseISTDay('2024-03-10').toISOString()).toBe('2024-03-09T18:30:00.000Z');
  });

  test.each(['2023-02-29', '2024-13-01', 'abc', '2024-1-1'])('rejects %s', (s) => {
    expect(parseISTDay(s)).toBeNull();
  });

  test('range: start inclusive, end exclusive', () => {
    const r = resolveRange({ from: '2024-01-01', to: '2024-01-31' });
    expect(r.days).toBe(31);
    expect(r.start.toISOString()).toBe('2023-12-31T18:30:00.000Z');
    expect(r.end.toISOString()).toBe('2024-01-31T18:30:00.000Z');
  });

  test('from after to, or a range above 366 days, is a 400', () => {
    expect(statusOf(() => resolveRange({ from: '2024-02-01', to: '2024-01-01' }))).toBe(400);
    expect(statusOf(() => resolveRange({ from: '2020-01-01', to: '2024-01-01' }))).toBe(400);
  });

  test('buckets cover empty days and months', () => {
    expect(listBuckets({ from: '2024-02-28', to: '2024-03-01', days: 3 }, 'day')).toEqual([
      '2024-02-28', '2024-02-29', '2024-03-01',
    ]);
    expect(listBuckets({ from: '2023-02-27', to: '2023-04-02', days: 35 }, 'month')).toEqual([
      '2023-02', '2023-03', '2023-04',
    ]);
  });
});

describe('TTLCache', () => {
  const loader = (counter) => async () => {
    counter.n++;
    await sleep(25);
    return counter.n;
  };

  test('second call is a hit and the loader ran once', async () => {
    const c = new TTLCache();
    const n = { n: 0 };
    const a = await c.getOrLoad('k', 500, loader(n));
    const b = await c.getOrLoad('k', 500, loader(n));
    expect([a.hit, b.hit, n.n]).toEqual([false, true, 1]);
  });

  test('5 simultaneous requests run the loader only once (no stampede)', async () => {
    const c = new TTLCache();
    const n = { n: 0 };
    const rs = await Promise.all(Array.from({ length: 5 }, () => c.getOrLoad('s', 500, loader(n))));
    expect(n.n).toBe(1);
    expect(rs.filter((r) => !r.hit)).toHaveLength(1);
  });

  test('entries expire after the TTL', async () => {
    const c = new TTLCache();
    const n = { n: 0 };
    await c.getOrLoad('e', 30, loader(n));
    await sleep(80);
    expect((await c.getOrLoad('e', 30, loader(n))).hit).toBe(false);
    expect(n.n).toBe(2);
  });

  test('errors are not cached', async () => {
    const c = new TTLCache();
    const boom = async () => {
      throw new Error('boom');
    };
    await expect(c.getOrLoad('f', 500, boom)).rejects.toThrow('boom');
    await expect(c.getOrLoad('f', 500, boom)).rejects.toThrow('boom');
    expect((await c.getOrLoad('f', 500, async () => 'ok')).data).toBe('ok');
  });

  test('ttl 0 disables caching, and size is capped', async () => {
    const c = new TTLCache({ maxEntries: 2 });
    const n = { n: 0 };
    await c.getOrLoad('z', 0, loader(n));
    await c.getOrLoad('z', 0, loader(n));
    expect(n.n).toBe(2);
    for (const k of ['x', 'y', 'w']) await c.getOrLoad(k, 1000, async () => k);
    expect(c.size).toBeLessThanOrEqual(2);
  });
});

describe('payment signatures', () => {
  const secret = 'unit-test-secret';
  const sig = (data) => crypto.createHmac('sha256', secret).update(data).digest('hex');

  test('accepts a correct payment signature', () => {
    expect(verifyPaymentSignature({ orderId: 'order_1', paymentId: 'pay_1', signature: sig('order_1|pay_1'), secret })).toBe(true);
  });

  test('rejects wrong secret, other payment id, wrong length and non-strings (without throwing)', () => {
    const good = sig('order_1|pay_1');
    expect(verifyPaymentSignature({ orderId: 'order_1', paymentId: 'pay_1', signature: good, secret: 'other' })).toBe(false);
    expect(verifyPaymentSignature({ orderId: 'order_1', paymentId: 'pay_2', signature: good, secret })).toBe(false);
    expect(verifyPaymentSignature({ orderId: 'order_1', paymentId: 'pay_1', signature: 'short', secret })).toBe(false);
    expect(verifyPaymentSignature({ orderId: 'order_1', paymentId: 'pay_1', signature: undefined, secret })).toBe(false);
  });

  test('webhook signature covers the exact raw bytes', () => {
    const raw = Buffer.from('{"a": 1}');
    expect(verifyWebhookSignature(raw, sig(raw), secret)).toBe(true);
    expect(verifyWebhookSignature(Buffer.from('{"a":1}'), sig(raw), secret)).toBe(false); // ek space ka farak
  });
});

describe('small helpers', () => {
  test('slugify', () => {
    expect(slugify('  Wireless Mouse (Pro)! ')).toBe('wireless-mouse-pro');
    expect(slugify('Café Crème')).toBe('cafe-creme');
    expect(slugify('!!!')).toBe('item');
  });

  test('escapeRegex makes special characters literal', () => {
    expect(escapeRegex('a.b*c')).toBe('a\\.b\\*c');
    expect(new RegExp(escapeRegex('(x)')).test('(x)')).toBe(true);
  });
});

describe('unsafe key guard', () => {
  test('lets normal bodies through, including "$" inside values', () => {
    expect(findUnsafeKey({ name: 'A', address: { city: 'Pune' }, note: '$100 . ok', list: [{ a: 1 }] })).toBeNull();
  });

  test.each([
    ['operator key', { email: { $ne: null } }, '$ne'],
    ['top-level operator', { $where: '1' }, '$where'],
    ['dotted key', { 'a.b': 1 }, 'a.b'],
    ['inside an array', { items: [{ ok: 1 }, { $gt: 1 }] }, '$gt'],
    ['__proto__ from JSON', JSON.parse('{"__proto__": {"role": "admin"}}'), '__proto__'],
    ['constructor', { constructor: { x: 1 } }, 'constructor'],
  ])('finds %s', (_label, body, expected) => {
    expect(findUnsafeKey(body)).toBe(expected);
  });

  test('refuses absurdly deep nesting', () => {
    let deep = { v: 1 };
    for (let i = 0; i < 12; i++) deep = { a: deep };
    expect(findUnsafeKey(deep)).toMatch(/too deep/);
  });
});

describe('log redaction', () => {
  test('authorization, cookie and razorpay signature never reach the log', () => {
    const lines = [];
    const log = pino({ redact: { paths: REDACT_PATHS, censor: '[redacted]' } }, { write: (s) => lines.push(s) });

    log.info(
      { req: { headers: { authorization: 'Bearer TOPSECRET', cookie: 'sid=abc', 'x-razorpay-signature': 'SIGSECRET', host: 'localhost' } } },
      'request'
    );

    const out = lines.join('');
    expect(out).not.toMatch(/TOPSECRET|sid=abc|SIGSECRET/);
    expect(out).toContain('[redacted]');
    expect(out).toContain('localhost'); // baaki headers rehte hain
  });
});