const { connect, disconnect } = require('./helpers/db');
const h = require('./helpers/api');
const { api, uid, sorted } = h;
const Product = require('../src/models/Product');

const tag = `T${uid()}`;
let admin, user, category, other;

beforeAll(async () => {
  await connect();
  admin = await h.makeAdmin();
  user = await h.directUser();
  category = await h.createCategory(admin);   // 5 products, sirf padhne ke tests ke liye
  other = await h.createCategory(admin);      // likhne wale tests ke liye

  for (const [i, price] of [1000, 2000, 3000, 4000, 5000].entries()) {
    await h.createProduct(admin, category, { name: `${tag} Item${i}`, price });
  }
});
afterAll(disconnect);

const list = (query = '') => api().get(`/api/v1/products?category=${category.slug}${query}`);

describe('reading products (public)', () => {
  test('no token needed, items and pagination metadata come back', async () => {
    const res = await api().get('/api/v1/products');
    expect(res.status).toBe(200);
    expect(res.body.items.length).toBeGreaterThan(0);
    expect(res.body.pagination).toMatchObject({ page: 1, total: 5 });
  });

  test('filter by category slug and by id; an unknown category is an empty list', async () => {
    expect((await list()).body.pagination.total).toBe(5);
    expect((await api().get(`/api/v1/products?category=${category.id}`)).body.pagination.total).toBe(5);

    const none = await api().get('/api/v1/products?category=no-such-category');
    expect(none.status).toBe(200);
    expect(none.body.items).toEqual([]);
  });

  test('price range filter, and min above max is a 400', async () => {
    expect((await list('&minPrice=2000&maxPrice=4000')).body.pagination.total).toBe(3);
    expect((await list('&minPrice=5000&maxPrice=1000')).status).toBe(400);
  });

  test('sorting by price both ways', async () => {
    const asc = (await list('&sort=price_asc')).body.items.map((i) => i.price);
    const desc = (await list('&sort=price_desc')).body.items.map((i) => i.price);
    expect(asc).toEqual([1000, 2000, 3000, 4000, 5000]);
    expect(desc).toEqual([5000, 4000, 3000, 2000, 1000]);
  });

  test('pagination: right page sizes and no duplicate across pages', async () => {
    const pages = [];
    for (const page of [1, 2, 3]) pages.push((await list(`&sort=price_asc&limit=2&page=${page}`)).body);

    expect(pages.map((p) => p.items.length)).toEqual([2, 2, 1]);
    expect(pages[0].pagination.totalPages).toBe(3);
    expect(new Set(pages.flatMap((p) => p.items.map((i) => i.id))).size).toBe(5);
  });

  test('search is case-insensitive and treats regex characters literally', async () => {
    const hit = await api().get(`/api/v1/products?search=${tag.toLowerCase()}`);
    expect(hit.body.pagination.total).toBe(5);

    const regex = await api().get(`/api/v1/products?search=${encodeURIComponent('.*')}`);
    expect(regex.status).toBe(200);
    expect(regex.body.pagination.total).toBe(0);
  });

  test.each(['limit=1000', 'limit=0', 'page=0', 'page=abc', 'sort=bogus', 'minPrice=-5', 'page=1&page=2'])(
    'bad query "%s" is a 400',
    async (q) => {
      expect((await api().get(`/api/v1/products?${q}`)).status).toBe(400);
    }
  );

  test('one product by id and by slug; missing ones are 404', async () => {
    const first = (await list('&limit=1')).body.items[0];
    expect((await api().get(`/api/v1/products/${first.id}`)).body.id).toBe(first.id);
    expect((await api().get(`/api/v1/products/${first.slug}`)).body.id).toBe(first.id);
    expect((await api().get(`/api/v1/products/${h.ZERO_ID}`)).status).toBe(404);
    expect((await api().get('/api/v1/products/no-such-slug')).status).toBe(404);
  });
});

describe('writing products (admin)', () => {
  const body = (extra = {}) => ({ name: `${tag} Write`, price: 1500, stock: 2, category: other.id, ...extra });

  test('anonymous gets 401, normal user gets 403', async () => {
    expect((await api().post('/api/v1/products').send(body())).status).toBe(401);
    expect((await api().post('/api/v1/products').set(user.auth).send(body())).status).toBe(403);
  });

  test('admin creates a product: slug is generated and a client-sent slug is ignored', async () => {
    const res = await api().post('/api/v1/products').set(admin.auth).send(body({ name: `${tag} Slugged`, slug: 'hacked' }));
    expect(res.status).toBe(201);
    expect(res.body.slug).toBe(`${tag.toLowerCase()}-slugged`);
    expect(res.body.category.slug).toBe(other.slug);
  });

  test.each([
    ['price with decimals', { price: 99.5 }],
    ['price as a string', { price: '100' }],
    ['price zero', { price: 0 }],
    ['negative stock', { stock: -1 }],
    ['invalid category id', { category: 'abc' }],
  ])('rejects %s (400)', async (_label, extra) => {
    expect((await api().post('/api/v1/products').set(admin.auth).send(body(extra))).status).toBe(400);
  });

  test('partial update changes only what was sent; rename keeps the slug; empty body is a 400', async () => {
    const p = await h.createProduct(admin, other, { stock: 7, price: 1000 });

    const price = await api().put(`/api/v1/products/${p.id}`).set(admin.auth).send({ price: 1500 });
    expect(price.body).toMatchObject({ price: 1500, stock: 7 }); // stock 0 nahi hua

    const renamed = await api().put(`/api/v1/products/${p.id}`).set(admin.auth).send({ name: `${tag} Renamed` });
    expect(renamed.body.slug).toBe(p.slug);

    expect((await api().put(`/api/v1/products/${p.id}`).set(admin.auth).send({})).status).toBe(400);
  });

  test('delete is a soft delete: hidden from the public, row stays in the database', async () => {
    const p = await h.createProduct(admin, other);

    expect((await api().delete(`/api/v1/products/${p.id}`).set(admin.auth)).status).toBe(204);
    expect((await api().get(`/api/v1/products/${p.id}`)).status).toBe(404);
    expect((await Product.findById(p.id)).isActive).toBe(false);

    const restored = await api().put(`/api/v1/products/${p.id}`).set(admin.auth).send({ isActive: true });
    expect(restored.status).toBe(200);
    expect((await api().get(`/api/v1/products/${p.id}`)).status).toBe(200);
  });
});

describe('categories', () => {
  test('duplicate name in a different case is a 409', async () => {
    const name = `Dup ${uid()}`;
    await h.createCategory(admin, name);
    const res = await api().post('/api/v1/categories').set(admin.auth).send({ name: name.toUpperCase() });
    expect(res.status).toBe(409);
  });

  test('a category that still has products cannot be deleted (409)', async () => {
    expect((await api().delete(`/api/v1/categories/${category.id}`).set(admin.auth)).status).toBe(409);
  });

  test('an empty category can be deleted, once', async () => {
    const c = await h.createCategory(admin);
    expect((await api().delete(`/api/v1/categories/${c.id}`).set(admin.auth)).status).toBe(204);
    expect((await api().delete(`/api/v1/categories/${c.id}`).set(admin.auth)).status).toBe(404);
  });
});

test('sorted helper sanity (keeps the import honest)', () => {
  expect(sorted([3, 1, 2])).toEqual([1, 2, 3]);
});