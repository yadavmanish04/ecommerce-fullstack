const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { connect, disconnect } = require('./helpers/db');
const { api, uid, directUser, PASSWORD, ZERO_ID } = require('./helpers/api');
const User = require('../src/models/User');

beforeAll(async () => {
  await connect();
});
afterAll(disconnect);

const signup = (body) => api().post('/api/v1/auth/signup').send(body);
const login = (body) => api().post('/api/v1/auth/login').send(body);
const newEmail = () => `auth_${uid()}@example.com`;

describe('signup', () => {
  test('creates a "user", returns a token and never returns the password', async () => {
    const email = newEmail();
    const res = await signup({ name: 'Asha', email, password: PASSWORD });

    expect(res.status).toBe(201);
    expect(res.body.token).toEqual(expect.any(String));
    expect(res.body.user).toMatchObject({ email, role: 'user' });
    expect(res.body.user).not.toHaveProperty('password');
  });

  test('stores a bcrypt hash, not the password', async () => {
    const email = newEmail();
    await signup({ name: 'Hash', email, password: PASSWORD });

    const saved = await User.findOne({ email }).select('+password');
    expect(saved.password).not.toBe(PASSWORD);
    expect(saved.password).toMatch(/^\$2[aby]\$10\$/);
    expect(bcrypt.getRounds(saved.password)).toBeGreaterThanOrEqual(10);
    expect(await bcrypt.compare(PASSWORD, saved.password)).toBe(true);
  });

  test('"role: admin" in the body is ignored (mass assignment)', async () => {
    const email = newEmail();
    const res = await signup({ name: 'Eve', email, password: PASSWORD, role: 'admin' });

    expect(res.status).toBe(201);
    expect(res.body.user.role).toBe('user');
    expect((await User.findOne({ email })).role).toBe('user');
  });

  test('the same email is rejected, even in a different case (409)', async () => {
    const email = newEmail();
    expect((await signup({ name: 'A', email, password: PASSWORD })).status).toBe(201);
    expect((await signup({ name: 'B', email: email.toUpperCase(), password: PASSWORD })).status).toBe(409);
  });

  test.each([
    ['empty name', { name: '', email: 'x@example.com', password: PASSWORD }, 'name'],
    ['invalid email', { name: 'X', email: 'not-an-email', password: PASSWORD }, 'email'],
    ['short password', { name: 'X', email: 'x@example.com', password: '123' }, 'password'],
    ['password above 72 bytes', { name: 'X', email: 'x@example.com', password: 'a'.repeat(73) }, 'password'],
    ['an empty body', {}, 'name'],
  ])('rejects %s with a field-wise error (400)', async (_label, body, field) => {
    const res = await signup(body);
    expect(res.status).toBe(400);
    expect(res.body.details.map((d) => d.field)).toContain(field);
  });
});

describe('login', () => {
  const email = newEmail();

  beforeAll(async () => {
    await signup({ name: 'Login User', email, password: PASSWORD });
  });

  test('correct credentials return a token (email is case-insensitive)', async () => {
    const a = await login({ email, password: PASSWORD });
    const b = await login({ email: email.toUpperCase(), password: PASSWORD });
    expect(a.status).toBe(200);
    expect(a.body.token).toEqual(expect.any(String));
    expect(b.status).toBe(200);
  });

  test('wrong password and unknown email look identical (no user enumeration)', async () => {
    const wrong = await login({ email, password: 'WrongPassword1' });
    const unknown = await login({ email: newEmail(), password: PASSWORD });

    expect(wrong.status).toBe(401);
    expect(unknown.status).toBe(401);
    expect(wrong.body.error).toBe(unknown.body.error);
  });

  test('objects instead of strings are rejected (NoSQL injection)', async () => {
    expect((await login({ email: { $ne: null }, password: PASSWORD })).status).toBe(400);
    expect((await login({ email, password: { $ne: null } })).status).toBe(400);
  });
});

describe('tokens', () => {
  let user;
  beforeAll(async () => {
    user = await directUser();
  });

  const me = (token, scheme = 'Bearer') =>
    api().get('/api/v1/auth/me').set('Authorization', `${scheme} ${token}`);
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');

  test('a valid token opens /me', async () => {
    const res = await me(user.token);
    expect(res.status).toBe(200);
    expect(res.body.user.email).toBe(user.email);
  });

  test('no token, wrong scheme, tampered token: 401', async () => {
    expect((await api().get('/api/v1/auth/me')).status).toBe(401);
    expect((await me(user.token, 'Token')).status).toBe(401);
    expect((await me(user.token + 'x')).status).toBe(401);
  });

  test('a token signed with another secret is rejected', async () => {
    const forged = jwt.sign({ sub: user.id }, 'x'.repeat(40), { algorithm: 'HS256' });
    expect((await me(forged)).status).toBe(401);
  });

  test('an expired token is rejected', async () => {
    const expired = jwt.sign(
      { sub: user.id, exp: Math.floor(Date.now() / 1000) - 60 },
      process.env.JWT_SECRET,
      { algorithm: 'HS256' }
    );
    expect((await me(expired)).status).toBe(401);
  });

  test('an unsigned token (alg: none) is rejected', async () => {
    const none = `${b64({ alg: 'none', typ: 'JWT' })}.${b64({ sub: user.id })}.`;
    expect((await me(none)).status).toBe(401);
  });

  test('the token of a deleted user stops working', async () => {
    const gone = await directUser('gone');
    await User.deleteOne({ _id: gone.id });
    expect((await me(gone.token)).status).toBe(401);
  });
});

describe('roles', () => {
  test('normal user gets 403 on admin routes, admin gets 200, no token gets 401', async () => {
    const user = await directUser();
    const admin = await directUser('boss', 'admin');

    expect((await api().get('/api/v1/admin/ping')).status).toBe(401);
    expect((await api().get('/api/v1/admin/ping').set(user.auth)).status).toBe(403);
    expect((await api().get('/api/v1/admin/ping').set(admin.auth)).status).toBe(200);
  });

  test('role is read from the database, so promotion works with the same token', async () => {
    const user = await directUser();
    expect((await api().get('/api/v1/admin/ping').set(user.auth)).status).toBe(403);

    await User.updateOne({ _id: user.id }, { role: 'admin' });
    expect((await api().get('/api/v1/admin/ping').set(user.auth)).status).toBe(200);
  });

  test('an unknown id in the token does not crash anything', async () => {
    const token = jwt.sign({ sub: ZERO_ID }, process.env.JWT_SECRET, { algorithm: 'HS256' });
    expect((await api().get('/api/v1/auth/me').set('Authorization', `Bearer ${token}`)).status).toBe(401);
  });
});