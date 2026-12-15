const { connect, disconnect } = require('./helpers/db');
const h = require('./helpers/api');
const { api, uid, sorted } = h;
const Cart = require('../src/models/Cart');
const Product = require('../src/models/Product');

let admin, category;

beforeAll(async () => {
  await connect();
  admin = await h.makeAdmin();
  category = await h.createCategory(admin);
});
afterAll(disconnect);

const getCart = (user) => api().get('/api/v1/cart').set(user.auth);
const lineOf = (cart, product) => cart.items.find((i) => i.productId === product.id);

test('the cart needs a login', async () => {
  expect((await api().get('/api/v1/cart')).status).toBe(401);
});

test('price, line total and subtotal come from the server; client price is ignored', async () => {
  const user = await h.directUser();
  const p = await h.createProduct(admin, category, { price: 1000, stock: 5 });

  const res = await api()
    .post('/api/v1/cart/items')
    .set(user.auth)
    .send({ productId: p.id, quantity: 2, price: 1, total: 1, unitPrice: 1 });

  expect(res.status).toBe(200);
  expect(res.body.items[0]).toMatchObject({ unitPrice: 1000, lineTotal: 2000, quantity: 2 });
  expect(res.body.subtotal).toBe(2000);

  const raw = await Cart.findOne({ user: user.id }).lean();
  expect(Object.keys(raw.items[0]).sort()).toEqual(['product', 'quantity']); // DB mein price hai hi nahi
});

test('adding the same product again merges into one line', async () => {
  const user = await h.directUser();
  const p = await h.createProduct(admin, category, { stock: 5 });

  await h.addToCart(user, p, 1);
  const res = await h.addToCart(user, p, 2);
  expect(res.body.items).toHaveLength(1);
  expect(res.body.items[0].quantity).toBe(3);
});

test.each([[0], [-1], [1.5], ['2'], [11]])('rejects quantity %p (400)', async (quantity) => {
  const user = await h.directUser();
  const p = await h.createProduct(admin, category, { stock: 50 });
  const res = await api().post('/api/v1/cart/items').set(user.auth).send({ productId: p.id, quantity });
  expect(res.status).toBe(400);
});

test('stock, availability and bad ids', async () => {
  const user = await h.directUser();
  const low = await h.createProduct(admin, category, { stock: 3 });
  const sold = await h.createProduct(admin, category, { stock: 0 });
  const hidden = await h.createProduct(admin, category, { isActive: false });

  expect((await h.addToCart(user, low, 4)).status).toBe(409);       // stock se zyada
  expect((await h.addToCart(user, sold, 1)).status).toBe(409);      // out of stock
  expect((await h.addToCart(user, hidden, 1)).status).toBe(404);    // inactive
  expect((await h.addToCart(user, { id: h.ZERO_ID }, 1)).status).toBe(404);

  const injection = await api().post('/api/v1/cart/items').set(user.auth).send({ productId: { $ne: null } });
  expect(injection.status).toBe(400);
});

test('the cart shows the live price; falling stock is flagged and excluded from the subtotal', async () => {
  const user = await h.directUser();
  const p = await h.createProduct(admin, category, { price: 1000, stock: 5 });
  await h.addToCart(user, p, 3);

  await api().put(`/api/v1/products/${p.id}`).set(admin.auth).send({ price: 1200 });
  let cart = (await getCart(user)).body;
  expect(lineOf(cart, p)).toMatchObject({ unitPrice: 1200, lineTotal: 3600 });

  await api().put(`/api/v1/products/${p.id}`).set(admin.auth).send({ stock: 1 });
  cart = (await getCart(user)).body;
  expect(lineOf(cart, p)).toMatchObject({ issue: 'insufficient_stock', payable: false });
  expect(cart.hasIssues).toBe(true);
  expect(cart.subtotal).toBe(0);
});

test('PATCH sets the exact quantity; DELETE removes the line; clearing twice is fine', async () => {
  const user = await h.directUser();
  const p = await h.createProduct(admin, category, { stock: 5 });
  await h.addToCart(user, p, 4);

  const set = await api().patch(`/api/v1/cart/items/${p.id}`).set(user.auth).send({ quantity: 2 });
  expect(lineOf(set.body, p).quantity).toBe(2);              // 6 nahi, 2
  expect((await api().patch(`/api/v1/cart/items/${p.id}`).set(user.auth).send({ quantity: 0 })).status).toBe(400);

  const removed = await api().delete(`/api/v1/cart/items/${p.id}`).set(user.auth);
  expect(removed.body.items).toEqual([]);
  expect((await api().delete(`/api/v1/cart/items/${p.id}`).set(user.auth)).status).toBe(404);

  expect((await api().delete('/api/v1/cart').set(user.auth)).status).toBe(200);
  expect((await api().delete('/api/v1/cart').set(user.auth)).status).toBe(200);
});

test("users never see each other's cart, and a body user id is ignored", async () => {
  const a = await h.directUser('a');
  const b = await h.directUser('b');
  const p = await h.createProduct(admin, category, { stock: 20 });

  await h.addToCart(a, p, 5);
  const res = await api().post('/api/v1/cart/items').set(b.auth).send({ productId: p.id, quantity: 1, user: a.id });

  expect(res.status).toBe(200);
  expect(lineOf(res.body, p).quantity).toBe(1);
  expect(lineOf((await getCart(a)).body, p).quantity).toBe(5);
  expect(await Cart.countDocuments({ user: a.id })).toBe(1);
});

test('parallel adds: no lost update, no second line, no going over stock', async () => {
  const user = await h.directUser();
  const p = await h.createProduct(admin, category, { stock: 5 });

  const first = await Promise.all([1, 2, 3, 4].map(() => h.addToCart(user, p, 1)));
  expect(first.map((r) => r.status)).toEqual([200, 200, 200, 200]);

  const cart = (await getCart(user)).body;
  expect(cart.items).toHaveLength(1);
  expect(cart.items[0].quantity).toBe(4);
  expect(await Cart.countDocuments({ user: user.id })).toBe(1);

  const more = await Promise.all([1, 2, 3].map(() => h.addToCart(user, p, 1))); // jagah sirf 1 ki
  expect(sorted(more.map((r) => r.status))).toEqual([200, 409, 409]);
  expect(lineOf((await getCart(user)).body, p).quantity).toBe(5);
});

test('a cart holds at most 20 different products, but existing lines can still grow', async () => {
  const user = await h.directUser();
  const bulk = await Product.insertMany(
    Array.from({ length: 21 }, (_, i) => ({
      name: `Bulk ${uid()} ${i}`,
      slug: `bulk-${uid()}-${i}`,
      price: 100,
      stock: 5,
      category: category.id,
    }))
  );

  for (let i = 0; i < 20; i++) {
    expect((await h.addToCart(user, { id: bulk[i].id })).status).toBe(200);
  }
  expect((await h.addToCart(user, { id: bulk[20].id })).status).toBe(409);

  const grow = await h.addToCart(user, { id: bulk[0].id });
  expect(grow.status).toBe(200);
  expect(grow.body.items).toHaveLength(20);
});