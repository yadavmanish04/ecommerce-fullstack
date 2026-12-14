const mongoose = require('mongoose');
const env = require('../src/config/env');
const User = require('../src/models/User');
const Product = require('../src/models/Product');
const Category = require('../src/models/Category');
const Cart = require('../src/models/Cart');

const BASE = `http://localhost:${env.PORT}/api/v1`;
const stamp = Date.now();
const ZERO_ID = '000000000000000000000000';
const N = (s) => `Test ${stamp} ${s}`;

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

const lineOf = (cart, productId) => cart?.items?.find((i) => i.productId === productId);

async function run() {
  let r;
  const pass = 'Password123';

  async function mkUser(tag) {
    const email = `test_${tag}_${stamp}@example.com`;
    const res = await call('POST', '/auth/signup', {
      body: { name: `User ${tag}`, email, password: pass },
    });
    return { token: res.data?.token, id: res.data?.user?.id, email };
  }

  const add = (user, productId, quantity, extra = {}) =>
    call('POST', '/cart/items', {
      token: user.token,
      body: { productId, ...(quantity === undefined ? {} : { quantity }), ...extra },
    });
  const getCart = (user) => call('GET', '/cart', { token: user.token });

  // ---------- Setup ----------
  const A = await mkUser('a');
  const B = await mkUser('b');
  const C = await mkUser('c');
  const ADMIN = await mkUser('admin');
  await User.updateOne({ email: ADMIN.email }, { role: 'admin' });
  check('Test users ready', [A, B, C, ADMIN].every((u) => u.token && u.id));

  r = await call('POST', '/categories', { token: ADMIN.token, body: { name: N('Cart stuff') } });
  const category = r.data;

  const mkProduct = async (label, price, stock, extra = {}) => {
    const res = await call('POST', '/products', {
      token: ADMIN.token,
      body: { name: N(label), price, stock, category: category.id, ...extra },
    });
    return res.data;
  };

  const P1 = await mkProduct('P1', 1000, 5);
  const P2 = await mkProduct('P2', 2500, 3);
  const P3 = await mkProduct('P3 sold out', 700, 0);
  const P4 = await mkProduct('P4', 100, 100);
  const P5 = await mkProduct('P5', 300, 5);
  const PX = await mkProduct('PX inactive', 500, 5, { isActive: false });
  check('Test products ready', [P1, P2, P3, P4, P5, PX].every((p) => p?.id));

  // ---------- Access control ----------
  r = await call('GET', '/cart');
  check('GET /cart without token (401)', r.status === 401, `got ${r.status}`);
  r = await call('POST', '/cart/items', { body: { productId: P1.id } });
  check('Add without token (401)', r.status === 401, `got ${r.status}`);
  r = await call('PATCH', `/cart/items/${P1.id}`, { body: { quantity: 1 } });
  check('Update without token (401)', r.status === 401, `got ${r.status}`);
  r = await call('DELETE', `/cart/items/${P1.id}`);
  check('Remove without token (401)', r.status === 401, `got ${r.status}`);
  r = await call('DELETE', '/cart');
  check('Clear without token (401)', r.status === 401, `got ${r.status}`);

  // ---------- Empty cart ----------
  r = await getCart(A);
  check(
    'Empty cart (200, no items, subtotal 0, no issues)',
    r.status === 200 && r.data?.items?.length === 0 && r.data.subtotal === 0 && r.data.itemCount === 0 && r.data.hasIssues === false,
    `got ${r.status}`
  );
  check('GET does not create a cart in the DB', (await Cart.countDocuments({ user: A.id })) === 0);

  // ---------- Add and merge ----------
  r = await add(A, P1.id, 2);
  check(
    'Add 2 x P1 (200): price, line total, subtotal and count are computed by the server',
    r.status === 200 && lineOf(r.data, P1.id)?.quantity === 2 && lineOf(r.data, P1.id)?.unitPrice === 1000 &&
      lineOf(r.data, P1.id)?.lineTotal === 2000 && r.data.subtotal === 2000 && r.data.itemCount === 2,
    `got ${r.status} ${JSON.stringify(r.data)}`
  );

  r = await add(A, P1.id); // quantity nahi bheji
  check('Quantity defaults to 1 and merges into the same line', r.status === 200 && r.data.items.length === 1 && lineOf(r.data, P1.id)?.quantity === 3, `got ${r.status}`);

  r = await add(A, P1.id, 1, { price: 1, total: 1, unitPrice: 1 });
  check('Client-sent price and total are ignored', r.status === 200 && lineOf(r.data, P1.id)?.quantity === 4 && lineOf(r.data, P1.id)?.unitPrice === 1000 && r.data.subtotal === 4000, `got ${JSON.stringify(r.data)}`);

  const raw = await Cart.findOne({ user: A.id }).lean();
  check(
    'Cart in the DB stores only product and quantity (no price)',
    raw && raw.items.every((i) => Object.keys(i).sort().join() === 'product,quantity')
  );

  r = await add(A, P2.id, 1);
  check('Second product makes a second line, subtotal 6500, count 5', r.status === 200 && r.data.items.length === 2 && r.data.subtotal === 6500 && r.data.itemCount === 5, `got ${JSON.stringify(r.data)}`);

  // ---------- Stock ke against checks ----------
  r = await add(A, P2.id, 3);
  check('Adding beyond stock (1 in cart + 3 > stock 3) (409)', r.status === 409, `got ${r.status}`);
  r = await getCart(A);
  check('Rejected add left the cart unchanged', lineOf(r.data, P2.id)?.quantity === 1);

  r = await add(A, P1.id, 2);
  check('Adding beyond stock for an existing line (4 + 2 > stock 5) (409)', r.status === 409, `got ${r.status}`);
  r = await add(A, P1.id, 1);
  check('Adding exactly up to stock works (5 of 5) (200)', r.status === 200 && lineOf(r.data, P1.id)?.quantity === 5, `got ${r.status}`);

  r = await add(A, P3.id, 1);
  check('Out-of-stock product (409)', r.status === 409, `got ${r.status}`);
  r = await add(A, PX.id, 1);
  check('Inactive product (404)', r.status === 404, `got ${r.status}`);
  r = await add(A, ZERO_ID, 1);
  check('Unknown product (404)', r.status === 404, `got ${r.status}`);

  // ---------- Input validation ----------
  const badBodies = [
    ['missing productId', { quantity: 1 }],
    ['invalid productId', { productId: 'abc' }],
    ['productId as object (NoSQL injection)', { productId: { $ne: null } }],
    ['quantity 0', { productId: P1.id, quantity: 0 }],
    ['negative quantity', { productId: P1.id, quantity: -1 }],
    ['fractional quantity', { productId: P1.id, quantity: 1.5 }],
    ['quantity as a string', { productId: P1.id, quantity: '2' }],
    ['quantity above the limit (11)', { productId: P1.id, quantity: 11 }],
  ];
  for (const [label, body] of badBodies) {
    r = await call('POST', '/cart/items', { token: A.token, body });
    check(`Reject ${label} (400)`, r.status === 400, `got ${r.status}`);
  }
  r = await getCart(A);
  check('Bad requests did not change the cart', lineOf(r.data, P1.id)?.quantity === 5 && r.data.items.length === 2);

  // ---------- Per-product limit (10) ----------
  r = await add(A, P4.id, 10);
  check('Add 10 of a product with plenty of stock (200)', r.status === 200 && lineOf(r.data, P4.id)?.quantity === 10, `got ${r.status}`);
  r = await add(A, P4.id, 1);
  check('11th unit of the same product (409)', r.status === 409, `got ${r.status}`);
  r = await getCart(A);
  check('Totals: subtotal 8500, count 16', r.data?.subtotal === 8500 && r.data?.itemCount === 16, `got ${r.data?.subtotal} / ${r.data?.itemCount}`);

  // ---------- Set quantity (PATCH) ----------
  r = await call('PATCH', `/cart/items/${P2.id}`, { token: A.token, body: { quantity: 3 } });
  check('Set quantity to stock limit (200)', r.status === 200 && lineOf(r.data, P2.id)?.quantity === 3, `got ${r.status}`);
  r = await call('PATCH', `/cart/items/${P2.id}`, { token: A.token, body: { quantity: 4 } });
  check('Set quantity above stock (409)', r.status === 409, `got ${r.status}`);
  r = await call('PATCH', `/cart/items/${P2.id}`, { token: A.token, body: { quantity: 0 } });
  check('Set quantity 0 (400, use DELETE to remove)', r.status === 400, `got ${r.status}`);
  r = await call('PATCH', `/cart/items/${P2.id}`, { token: A.token, body: { quantity: 1.5 } });
  check('Set fractional quantity (400)', r.status === 400, `got ${r.status}`);
  r = await call('PATCH', '/cart/items/abc', { token: A.token, body: { quantity: 1 } });
  check('PATCH with invalid product id (400)', r.status === 400, `got ${r.status}`);
  r = await call('PATCH', `/cart/items/${P5.id}`, { token: A.token, body: { quantity: 1 } });
  check('PATCH a product that is not in the cart (404)', r.status === 404, `got ${r.status}`);
  r = await call('PATCH', `/cart/items/${ZERO_ID}`, { token: A.token, body: { quantity: 1 } });
  check('PATCH an unknown product (404)', r.status === 404, `got ${r.status}`);

  r = await call('PATCH', `/cart/items/${P1.id}`, { token: A.token, body: { quantity: 2 } });
  check('PATCH sets the exact quantity (5 becomes 2, not 7)', r.status === 200 && lineOf(r.data, P1.id)?.quantity === 2, `got ${r.status}`);
  check('Totals: subtotal 10500, count 15', r.data?.subtotal === 10500 && r.data?.itemCount === 15, `got ${r.data?.subtotal} / ${r.data?.itemCount}`);

  // ---------- Live price aur stock changes ----------
  r = await call('PUT', `/products/${P1.id}`, { token: ADMIN.token, body: { price: 1200 } });
  check('Admin changes P1 price (200)', r.status === 200, `got ${r.status}`);
  r = await getCart(A);
  check(
    'Cart shows the NEW price (not frozen in the cart): 2 x 1200, subtotal 10900',
    lineOf(r.data, P1.id)?.unitPrice === 1200 && lineOf(r.data, P1.id)?.lineTotal === 2400 && r.data.subtotal === 10900,
    `got ${JSON.stringify(lineOf(r.data, P1.id))} ${r.data?.subtotal}`
  );

  await call('PUT', `/products/${P2.id}`, { token: ADMIN.token, body: { stock: 1 } });
  r = await getCart(A);
  let l = lineOf(r.data, P2.id);
  check(
    'Stock dropped below the cart quantity: insufficient_stock, not payable, hasIssues',
    l?.issue === 'insufficient_stock' && l.payable === false && l.message === 'Only 1 left' && r.data.hasIssues === true,
    `got ${JSON.stringify(l)}`
  );
  check('Problem line is excluded from subtotal (2400 + 1000), but still counted in itemCount', r.data?.subtotal === 3400 && r.data?.itemCount === 15, `got ${r.data?.subtotal} / ${r.data?.itemCount}`);

  await call('PUT', `/products/${P2.id}`, { token: ADMIN.token, body: { stock: 0 } });
  r = await getCart(A);
  check('Stock 0 gives out_of_stock', lineOf(r.data, P2.id)?.issue === 'out_of_stock', `got ${lineOf(r.data, P2.id)?.issue}`);

  r = await call('DELETE', `/products/${P1.id}`, { token: ADMIN.token });
  check('Admin soft-deletes P1 (204)', r.status === 204, `got ${r.status}`);
  r = await getCart(A);
  l = lineOf(r.data, P1.id);
  check('Deleted product shows as unavailable and is excluded from the subtotal', l?.issue === 'unavailable' && l.payable === false && r.data.subtotal === 1000, `got ${JSON.stringify(l)} ${r.data?.subtotal}`);
  r = await call('PATCH', `/cart/items/${P1.id}`, { token: A.token, body: { quantity: 1 } });
  check('Cannot change quantity of an unavailable product (404)', r.status === 404, `got ${r.status}`);

  // ---------- Remove ----------
  r = await call('DELETE', `/cart/items/${P1.id}`, { token: A.token });
  check('Unavailable product can still be removed (200)', r.status === 200 && !lineOf(r.data, P1.id) && r.data.items.length === 2, `got ${r.status}`);
  r = await call('DELETE', `/cart/items/${P1.id}`, { token: A.token });
  check('Remove the same item again (404)', r.status === 404, `got ${r.status}`);
  r = await call('DELETE', '/cart/items/abc', { token: A.token });
  check('Remove with invalid id (400)', r.status === 400, `got ${r.status}`);
  r = await call('DELETE', `/cart/items/${P5.id}`, { token: A.token });
  check('Remove a product that is not in the cart (404)', r.status === 404, `got ${r.status}`);

  // ---------- Isolation ----------
  r = await getCart(B);
  check("B's cart is empty while A has items", r.status === 200 && r.data.items.length === 0);

  r = await add(B, P4.id, 1, { user: A.id });
  check("B's request carrying A's user id still lands in B's own cart", r.status === 200 && lineOf(r.data, P4.id)?.quantity === 1, `got ${r.status}`);
  r = await getCart(A);
  check("A's cart is untouched by B (P4 still 10)", lineOf(r.data, P4.id)?.quantity === 10);
  check('Each user has exactly one cart document', (await Cart.countDocuments({ user: A.id })) === 1 && (await Cart.countDocuments({ user: B.id })) === 1);

  // ---------- Clear ----------
  r = await call('DELETE', '/cart', { token: A.token });
  check('Clear cart (200, empty)', r.status === 200 && r.data.items.length === 0 && r.data.subtotal === 0, `got ${r.status}`);
  r = await call('DELETE', '/cart', { token: A.token });
  check('Clearing an already empty cart is fine (200)', r.status === 200, `got ${r.status}`);

  // ---------- Races (parallel requests) ----------
  const burst = (user, n) => Promise.all(Array.from({ length: n }, () => add(user, P5.id, 1)));

  let rs = await burst(C, 4); // C ka cart abhi bana hi nahi, P5 ka stock 5
  check('4 parallel adds on a brand-new cart all succeed (200)', rs.every((x) => x.status === 200), `got ${rs.map((x) => x.status)}`);
  r = await getCart(C);
  check(
    'Parallel adds: exactly one line, no lost updates (quantity 4)',
    r.data.items.filter((i) => i.productId === P5.id).length === 1 && lineOf(r.data, P5.id)?.quantity === 4,
    `got ${JSON.stringify(r.data.items)}`
  );
  check('Parallel cart creation left exactly one cart document', (await Cart.countDocuments({ user: C.id })) === 1);

  rs = await burst(C, 3); // stock 5, 4 ho chuke: sirf 1 ki jagah
  const ok = rs.filter((x) => x.status === 200).length;
  const conflict = rs.filter((x) => x.status === 409).length;
  check('3 parallel adds with room for only 1: exactly one wins, the rest get 409', ok === 1 && conflict === 2, `got ${rs.map((x) => x.status)}`);
  r = await getCart(C);
  check('Quantity never exceeded stock (5)', lineOf(r.data, P5.id)?.quantity === 5, `got ${lineOf(r.data, P5.id)?.quantity}`);

  // ---------- Max lines ----------
  await call('DELETE', '/cart', { token: B.token });
  const bulk = await Product.insertMany(
    Array.from({ length: 21 }, (_, i) => ({
      name: N(`Bulk ${i}`),
      slug: `test-${stamp}-bulk-${i}`,
      price: 100,
      stock: 5,
      category: category.id,
    }))
  );

  let allOk = true;
  for (let i = 0; i < 20; i++) {
    r = await add(B, bulk[i].id, 1);
    if (r.status !== 200) allOk = false;
  }
  check('Add 20 different products (200 each)', allOk);

  r = await add(B, bulk[20].id, 1);
  check('21st different product (409, cart line limit)', r.status === 409, `got ${r.status}`);

  r = await add(B, bulk[0].id, 1);
  check('A full cart still lets you increase an existing line (200)', r.status === 200 && lineOf(r.data, bulk[0].id)?.quantity === 2, `got ${r.status}`);
  check('Cart has exactly 20 lines', r.data?.items?.length === 20, `got ${r.data?.items?.length}`);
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
    const users = await User.find({ email: new RegExp(`^test_(a|b|c|admin)_${stamp}@`) }).select('_id');
    const carts = await Cart.deleteMany({ user: { $in: users.map((u) => u._id) } });
    const p = await Product.deleteMany({ name: re });
    const c = await Category.deleteMany({ name: re });
    const u = await User.deleteMany({ _id: { $in: users.map((x) => x._id) } });
    console.log(
      `\n(cleanup: ${carts.deletedCount} carts, ${p.deletedCount} products, ${c.deletedCount} categories, ${u.deletedCount} users deleted)`
    );
    await mongoose.connection.close();
  }
  console.log(`Result: ${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}

main();