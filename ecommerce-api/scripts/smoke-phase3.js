const mongoose = require('mongoose');
const env = require('../src/config/env');
const User = require('../src/models/User');
const Product = require('../src/models/Product');
const Category = require('../src/models/Category');

const BASE = `http://localhost:${env.PORT}/api/v1`;
const stamp = Date.now();
const ZERO_ID = '000000000000000000000000';
const N = (s) => `Test ${stamp} ${s}`; // sab test data isi prefix se, cleanup aasan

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

async function call(method, url, { body, token } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;

  const res = await fetch(BASE + url, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data = text;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {}
  return { status: res.status, data };
}

const itemsOf = (r) => r.data?.items || [];
const totalOf = (r) => r.data?.pagination?.total;

async function run() {
  let r;
  const pass = 'Password123';
  const userEmail = `test_user_${stamp}@example.com`;
  const adminEmail = `test_admin_${stamp}@example.com`;

  // ---------- Users ----------
  r = await call('POST', '/auth/signup', { body: { name: 'Shopper', email: userEmail, password: pass } });
  const userToken = r.data?.token;
  r = await call('POST', '/auth/signup', { body: { name: 'Boss', email: adminEmail, password: pass } });
  const adminToken = r.data?.token;
  await User.updateOne({ email: adminEmail }, { role: 'admin' });
  check('Test user and admin ready', !!userToken && !!adminToken);

  // ---------- Categories ----------
  const catName = N('Gadgets');

  r = await call('POST', '/categories', { body: { name: catName }, token: userToken });
  check('Normal user cannot create category (403)', r.status === 403, `got ${r.status}`);

  r = await call('POST', '/categories', { body: { name: catName } });
  check('Create category without token (401)', r.status === 401, `got ${r.status}`);

  r = await call('POST', '/categories', {
    body: { name: catName, description: 'Test category', slug: 'hacked' },
    token: adminToken,
  });
  check(
    'Admin creates category (201, slug auto-generated, client slug ignored)',
    r.status === 201 && r.data?.slug === `test-${stamp}-gadgets`,
    `got ${r.status} ${r.data?.slug}`
  );
  const category = r.data;

  r = await call('POST', '/categories', { body: { name: catName.toUpperCase() }, token: adminToken });
  check('Duplicate category in different case (409)', r.status === 409, `got ${r.status}`);

  r = await call('POST', '/categories', { body: { name: 'A' }, token: adminToken });
  check('Too short category name (400)', r.status === 400, `got ${r.status}`);

  r = await call('GET', '/categories');
  check(
    'Public can list categories (200)',
    r.status === 200 && Array.isArray(r.data) && r.data.some((c) => c.id === category?.id),
    `got ${r.status}`
  );

  // ---------- Products: create ----------
  const mk = (name, price, extra = {}) =>
    call('POST', '/products', {
      token: adminToken,
      body: { name, price, stock: 10, category: category.id, ...extra },
    });

  r = await call('POST', '/products', {
    token: userToken,
    body: { name: N('Nope'), price: 1000, category: category.id },
  });
  check('Normal user cannot create product (403)', r.status === 403, `got ${r.status}`);

  r = await call('POST', '/products', { body: { name: N('Nope'), price: 1000, category: category.id } });
  check('Create product without token (401)', r.status === 401, `got ${r.status}`);

  const made = {};
  for (const [label, price] of [['Alpha', 1000], ['Beta', 2000], ['Gamma', 3000], ['Delta', 4000], ['Epsilon', 5000]]) {
    r = await mk(N(label), price);
    check(`Admin creates product ${label} (201)`, r.status === 201, `got ${r.status} ${JSON.stringify(r.data)}`);
    made[label] = r.data;
  }
  const alpha = made.Alpha;
  check(
    'Product has integer price, auto slug, populated category',
    alpha?.price === 1000 && alpha?.slug === `test-${stamp}-alpha` && alpha?.category?.slug === category.slug && alpha?.isActive === true
  );

  // ---------- Products: list, filters, sort, pagination ----------
  const q = `category=${category.slug}`;

  r = await call('GET', '/products');
  check(
    'Public list works without token (200, items + pagination)',
    r.status === 200 && Array.isArray(r.data?.items) && r.data?.pagination?.page === 1,
    `got ${r.status}`
  );

  r = await call('GET', `/products?${q}`);
  check('Filter by category slug', totalOf(r) === 5, `got total ${totalOf(r)}`);

  r = await call('GET', `/products?category=${category.id}`);
  check('Filter by category id', totalOf(r) === 5, `got total ${totalOf(r)}`);

  r = await call('GET', '/products?category=no-such-category');
  check('Unknown category gives empty list (200)', r.status === 200 && totalOf(r) === 0, `got ${r.status}`);

  r = await call('GET', `/products?${q}&minPrice=2000&maxPrice=4000`);
  check('Price range filter', totalOf(r) === 3, `got total ${totalOf(r)}`);

  r = await call('GET', `/products?${q}&minPrice=5000&maxPrice=1000`);
  check('minPrice > maxPrice (400)', r.status === 400, `got ${r.status}`);

  r = await call('GET', `/products?${q}&sort=price_asc`);
  check(
    'Sort by price ascending',
    JSON.stringify(itemsOf(r).map((i) => i.price)) === JSON.stringify([1000, 2000, 3000, 4000, 5000])
  );

  r = await call('GET', `/products?${q}&sort=price_desc`);
  check(
    'Sort by price descending',
    JSON.stringify(itemsOf(r).map((i) => i.price)) === JSON.stringify([5000, 4000, 3000, 2000, 1000])
  );

  const p1 = await call('GET', `/products?${q}&sort=price_asc&limit=2&page=1`);
  const p2 = await call('GET', `/products?${q}&sort=price_asc&limit=2&page=2`);
  const p3 = await call('GET', `/products?${q}&sort=price_asc&limit=2&page=3`);
  check(
    'Pagination: page 1 has 2 items, total 5, totalPages 3',
    itemsOf(p1).length === 2 && totalOf(p1) === 5 && p1.data?.pagination?.totalPages === 3
  );
  check('Pagination: last page has 1 item', itemsOf(p3).length === 1);
  const ids = [...itemsOf(p1), ...itemsOf(p2), ...itemsOf(p3)].map((i) => i.id);
  check('Pagination: no duplicates across pages', new Set(ids).size === 5);

  r = await call('GET', `/products?${q}&page=99`);
  check('Page beyond the end gives empty items (200)', r.status === 200 && itemsOf(r).length === 0, `got ${r.status}`);

  r = await call('GET', `/products?search=${stamp}`);
  check('Search by name', totalOf(r) === 5, `got total ${totalOf(r)}`);

  r = await call('GET', `/products?search=${encodeURIComponent(`${stamp} ALPHA`)}`);
  check('Search is case-insensitive', totalOf(r) === 1, `got total ${totalOf(r)}`);

  r = await call('GET', `/products?search=${encodeURIComponent('.*')}`);
  check('Regex characters in search are treated literally', r.status === 200 && totalOf(r) === 0, `got ${r.status} total ${totalOf(r)}`);

  for (const bad of ['limit=1000', 'limit=0', 'page=0', 'page=abc', 'sort=bogus', 'minPrice=-5']) {
    r = await call('GET', `/products?${bad}`);
    check(`Bad query "${bad}" (400)`, r.status === 400, `got ${r.status}`);
  }

  // ---------- Products: single ----------
  r = await call('GET', `/products/${alpha?.id}`);
  check('Get product by id (200)', r.status === 200 && r.data?.name === N('Alpha'), `got ${r.status}`);

  r = await call('GET', `/products/${alpha?.slug}`);
  check('Get product by slug (200)', r.status === 200 && r.data?.id === alpha?.id, `got ${r.status}`);

  r = await call('GET', `/products/${ZERO_ID}`);
  check('Missing id (404)', r.status === 404, `got ${r.status}`);

  r = await call('GET', '/products/no-such-slug');
  check('Missing slug (404)', r.status === 404, `got ${r.status}`);

  // ---------- Products: validation, defaults, mass assignment ----------
  const bad = [
    ['price with decimals (99.5)', { price: 99.5 }],
    ['price as string ("100")', { price: '100' }],
    ['price zero', { price: 0 }],
    ['negative stock', { stock: -1 }],
    ['invalid category id format', { category: 'abc' }],
  ];
  for (const [label, extra] of bad) {
    r = await mk(N('Bad'), 1000, extra);
    check(`Reject ${label} (400)`, r.status === 400, `got ${r.status}`);
  }

  r = await mk(N('Bad'), 1000, { category: ZERO_ID });
  check('Unknown category id (404)', r.status === 404, `got ${r.status}`);

  r = await call('POST', '/products', { token: adminToken, body: { price: 1000, category: category.id } });
  check('Missing name (400)', r.status === 400, `got ${r.status}`);

  r = await call('POST', '/products', {
    token: adminToken,
    body: { name: N('Defaults'), price: 1000, category: category.id },
  });
  check(
    'Defaults applied on create (stock 0, empty description, active)',
    r.status === 201 && r.data?.stock === 0 && r.data?.description === '' && r.data?.isActive === true,
    `got ${r.status}`
  );

  r = await mk(N('Mass'), 1000, { slug: 'hacked-slug', id: ZERO_ID });
  check('Client cannot set slug or id', r.status === 201 && r.data?.slug === `test-${stamp}-mass` && r.data?.id !== ZERO_ID, `got slug ${r.data?.slug}`);

  r = await mk(N('Alpha'), 1000);
  check(
    'Same name gives a different unique slug',
    r.status === 201 && r.data?.slug !== alpha?.slug && r.data?.slug?.startsWith(`test-${stamp}-alpha-`),
    `got ${r.data?.slug}`
  );

  r = await mk(N('Hidden'), 1000, { isActive: false });
  check('Create inactive product (201)', r.status === 201 && r.data?.isActive === false, `got ${r.status}`);
  const hidden = r.data;
  r = await call('GET', `/products?search=${encodeURIComponent(`${stamp} hidden`)}`);
  check('Inactive product not in public list', totalOf(r) === 0, `got total ${totalOf(r)}`);
  r = await call('GET', `/products/${hidden?.slug}`);
  check('Inactive product by slug (404)', r.status === 404, `got ${r.status}`);

  // ---------- Products: update ----------
  r = await call('PUT', `/products/${alpha?.id}`, { token: adminToken, body: { price: 1500 } });
  check(
    'Partial update changes only price (stock stays 10)',
    r.status === 200 && r.data?.price === 1500 && r.data?.stock === 10,
    `got ${r.status} stock ${r.data?.stock}`
  );

  r = await call('PUT', `/products/${alpha?.id}`, { token: adminToken, body: { name: N('Alpha Renamed') } });
  check('Renaming keeps the slug unchanged', r.status === 200 && r.data?.slug === alpha?.slug, `got slug ${r.data?.slug}`);

  r = await call('PUT', `/products/${alpha?.id}`, { token: adminToken, body: {} });
  check('Empty update body (400)', r.status === 400, `got ${r.status}`);

  r = await call('PUT', `/products/${alpha?.id}`, { token: adminToken, body: { price: -5 } });
  check('Negative price on update (400)', r.status === 400, `got ${r.status}`);

  r = await call('PUT', `/products/${alpha?.id}`, { token: adminToken, body: { category: ZERO_ID } });
  check('Update to unknown category (404)', r.status === 404, `got ${r.status}`);

  r = await call('PUT', `/products/${alpha?.id}`, { token: userToken, body: { price: 1 } });
  check('Normal user cannot update (403)', r.status === 403, `got ${r.status}`);

  r = await call('PUT', '/products/abc', { token: adminToken, body: { price: 1 } });
  check('Invalid id on update (400)', r.status === 400, `got ${r.status}`);

  r = await call('PUT', `/products/${ZERO_ID}`, { token: adminToken, body: { price: 1000 } });
  check('Update missing product (404)', r.status === 404, `got ${r.status}`);

  // ---------- Products: soft delete ----------
  r = await call('DELETE', `/products/${alpha?.id}`, { token: userToken });
  check('Normal user cannot delete (403)', r.status === 403, `got ${r.status}`);

  r = await call('DELETE', `/products/${alpha?.id}`, { token: adminToken });
  check('Admin soft-deletes product (204)', r.status === 204, `got ${r.status}`);

  r = await call('GET', `/products/${alpha?.id}`);
  check('Deleted product is hidden (404)', r.status === 404, `got ${r.status}`);

  r = await call('GET', `/products?${q}&limit=50`);
  check('Deleted product not in list', !itemsOf(r).some((i) => i.id === alpha?.id));

  const row = await Product.findById(alpha?.id);
  check('Soft delete keeps the row in DB (isActive=false)', row && row.isActive === false);

  r = await call('PUT', `/products/${alpha?.id}`, { token: adminToken, body: { isActive: true } });
  check('Admin can restore product (200)', r.status === 200 && r.data?.isActive === true, `got ${r.status}`);

  r = await call('GET', `/products/${alpha?.id}`);
  check('Restored product is visible again (200)', r.status === 200, `got ${r.status}`);

  // ---------- Categories: update and delete ----------
  r = await call('PUT', `/categories/${category.id}`, { token: adminToken, body: { name: N('Gadgets Plus') } });
  check('Category rename keeps slug', r.status === 200 && r.data?.slug === category.slug, `got ${r.status} ${r.data?.slug}`);

  r = await call('DELETE', `/categories/${category.id}`, { token: adminToken });
  check('Cannot delete category that has products (409)', r.status === 409, `got ${r.status}`);

  r = await call('POST', '/categories', { body: { name: N('Empty') }, token: adminToken });
  const empty = r.data;
  r = await call('DELETE', `/categories/${empty?.id}`, { token: userToken });
  check('Normal user cannot delete category (403)', r.status === 403, `got ${r.status}`);
  r = await call('DELETE', `/categories/${empty?.id}`, { token: adminToken });
  check('Admin deletes empty category (204)', r.status === 204, `got ${r.status}`);
  r = await call('DELETE', `/categories/${empty?.id}`, { token: adminToken });
  check('Delete category again (404)', r.status === 404, `got ${r.status}`);
}

async function main() {
  await mongoose.connect(env.MONGO_URI);
  try {
    await run();
  } catch (err) {
    failed++;
    console.error(`\nTest run crashed: ${err.message}`);
    console.error('Is the server running (npm run dev)?');
  } finally {
    const re = new RegExp(`^Test ${stamp} `);
    const p = await Product.deleteMany({ name: re });
    const c = await Category.deleteMany({ name: re });
    const u = await User.deleteMany({ email: new RegExp(`^test_(user|admin)_${stamp}@`) });
    console.log(`\n(cleanup: ${p.deletedCount} products, ${c.deletedCount} categories, ${u.deletedCount} users deleted)`);
    await mongoose.connection.close();
  }
  console.log(`Result: ${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}

main();