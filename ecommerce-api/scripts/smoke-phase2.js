const mongoose = require('mongoose');
const env = require('../src/config/env');
const User = require('../src/models/User');

const BASE = `http://localhost:${env.PORT}`;
const stamp = Date.now();

let passed = 0;
let failed = 0;

function check(name, condition, extra = '') {
  if (condition) {
    passed++;
    console.log(`✅ ${name}`);
  } else {
    failed++;
    console.log(`❌ ${name} ${extra}`);
  }
}

async function call(method, url, { body, token, headers = {} } = {}) {
  const h = { 'Content-Type': 'application/json', ...headers };
  if (token) h.Authorization = `Bearer ${token}`;

  const res = await fetch(BASE + url, {
    method,
    headers: h,
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data = text;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {}
  return { status: res.status, data };
}

const API = '/api/v1';
const pass = 'Password123';

async function run() {
  let r;
  const emailA = `test_a_${stamp}@example.com`;
  const emailB = `test_b_${stamp}@example.com`;

  // ---------- Server ----------
  r = await call('GET', '/health');
  check('Server is running (200)', r.status === 200, `got ${r.status}`);

  // ---------- Signup ----------
  r = await call('POST', `${API}/auth/signup`, {
    body: { name: 'User A', email: emailA, password: pass },
  });
  check('Signup (201)', r.status === 201, `got ${r.status}`);
  const tokenA = r.data?.token;
  check(
    'Signup returns token, role=user, no password',
    !!tokenA && r.data.user?.role === 'user' && !('password' in r.data.user)
  );

  r = await call('POST', `${API}/auth/signup`, {
    body: { name: 'User B', email: emailB, password: pass, role: 'admin' },
  });
  check('Mass assignment: role=admin in body is ignored', r.status === 201 && r.data.user?.role === 'user', `got role ${r.data?.user?.role}`);

  r = await call('POST', `${API}/auth/signup`, {
    body: { name: 'User A', email: emailA, password: pass },
  });
  check('Duplicate email (409)', r.status === 409, `got ${r.status}`);

  r = await call('POST', `${API}/auth/signup`, {
    body: { name: 'User A', email: emailA.toUpperCase(), password: pass },
  });
  check('Duplicate email in different case (409)', r.status === 409, `got ${r.status}`);

  r = await call('POST', `${API}/auth/signup`, {
    body: { name: 'X', email: 'not-an-email', password: pass },
  });
  check(
    'Invalid email (400 with details)',
    r.status === 400 && Array.isArray(r.data?.details) && r.data.details.some((d) => d.field === 'email'),
    `got ${r.status}`
  );

  r = await call('POST', `${API}/auth/signup`, {
    body: { name: 'X', email: `short_${stamp}@example.com`, password: '123' },
  });
  check('Short password (400)', r.status === 400, `got ${r.status}`);

  r = await call('POST', `${API}/auth/signup`, {
    body: { email: `noname_${stamp}@example.com`, password: pass },
  });
  check('Missing name (400)', r.status === 400, `got ${r.status}`);

  // ---------- Login ----------
  const wrongPw = await call('POST', `${API}/auth/login`, {
    body: { email: emailA, password: 'wrong-password' },
  });
  check('Login wrong password (401)', wrongPw.status === 401, `got ${wrongPw.status}`);

  const unknown = await call('POST', `${API}/auth/login`, {
    body: { email: `nobody_${stamp}@example.com`, password: pass },
  });
  check('Login unknown email (401)', unknown.status === 401, `got ${unknown.status}`);

  check(
    'Same error message for both (no user enumeration)',
    wrongPw.data?.error === unknown.data?.error
  );

  r = await call('POST', `${API}/auth/login`, {
    body: { email: { $ne: null }, password: pass },
  });
  check('Login with object as email is rejected (400)', r.status === 400, `got ${r.status}`);

  r = await call('POST', `${API}/auth/login`, {
    body: { email: emailA, password: { $ne: null } },
  });
  check('Login with object as password is rejected (400)', r.status === 400, `got ${r.status}`);

  r = await call('POST', `${API}/auth/login`, { body: { email: emailA, password: pass } });
  check('Login correct (200 + token)', r.status === 200 && !!r.data?.token, `got ${r.status}`);

  r = await call('POST', `${API}/auth/login`, {
    body: { email: emailA.toUpperCase(), password: pass },
  });
  check('Login email is case-insensitive (200)', r.status === 200, `got ${r.status}`);

  // ---------- /me ----------
  r = await call('GET', `${API}/auth/me`, { token: tokenA });
  check('GET /me with token (200)', r.status === 200 && r.data?.user?.email === emailA, `got ${r.status}`);

  r = await call('GET', `${API}/auth/me`);
  check('GET /me without token (401)', r.status === 401, `got ${r.status}`);

  r = await call('GET', `${API}/auth/me`, { token: tokenA + 'x' });
  check('GET /me with tampered token (401)', r.status === 401, `got ${r.status}`);

  r = await call('GET', `${API}/auth/me`, { headers: { Authorization: `Token ${tokenA}` } });
  check('GET /me with wrong scheme (401)', r.status === 401, `got ${r.status}`);

  // ---------- Roles ----------
  r = await call('GET', `${API}/admin/ping`, { token: tokenA });
  check('Admin route as normal user (403)', r.status === 403, `got ${r.status}`);

  r = await call('GET', `${API}/admin/ping`);
  check('Admin route without token (401)', r.status === 401, `got ${r.status}`);

  // Role DB se aati hai, token mein nahi: promote karte hi purana token bhi admin ban jata hai
  await User.updateOne({ email: emailA }, { role: 'admin' });
  r = await call('GET', `${API}/admin/ping`, { token: tokenA });
  check('After promotion in DB, same token works as admin (200)', r.status === 200, `got ${r.status}`);

  // ---------- Seeded admin ----------
  if (process.env.ADMIN_EMAIL && process.env.ADMIN_PASSWORD) {
    r = await call('POST', `${API}/auth/login`, {
      body: { email: process.env.ADMIN_EMAIL, password: process.env.ADMIN_PASSWORD },
    });
    check('Seeded admin can log in (role=admin)', r.status === 200 && r.data?.user?.role === 'admin', `got ${r.status}`);

    r = await call('GET', `${API}/admin/ping`, { token: r.data?.token });
    check('Seeded admin can access admin route (200)', r.status === 200, `got ${r.status}`);
  } else {
    console.log('⚠️  ADMIN_EMAIL / ADMIN_PASSWORD not set, skipping seeded admin checks');
  }
}

async function main() {
  await mongoose.connect(env.MONGO_URI);
  try {
    await run();
  } finally {
    // Sirf apne test users hatao
    const del = await User.deleteMany({ email: /^(test_|short_|noname_|nobody_).*@example\.com$/ });
    console.log(`\n(cleanup: ${del.deletedCount} test users deleted)`);
    await mongoose.connection.close();
  }
  console.log(`Result: ${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}

main().catch((err) => {
  console.error('Test run failed:', err.message);
  process.exit(1);
});