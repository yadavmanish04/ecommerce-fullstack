const { connect, disconnect } = require('./helpers/db');
const h = require('./helpers/api');
const { api, uid } = h;

const tag = `AP${uid()}`;
let admin, user, cat1, cat2, hidden;

beforeAll(async () => {
  await connect();
  admin = await h.makeAdmin();
  user = await h.directUser();
  cat1 = await h.createCategory(admin);
  cat2 = await h.createCategory(admin);
  await h.createProduct(admin, cat1, { name: `${tag} Alpha`, price: 1000, stock: 5 });
  await h.createProduct(admin, cat1, { name: `${tag} Beta`, price: 2000, stock: 0 });
  hidden = await h.createProduct(admin, cat2, { name: `${tag} Hidden`, price: 3000, stock: 9, isActive: false });
});
afterAll(disconnect);

const list = (query = '') => api().get(`/api/v1/admin/products?search=${tag}${query}`).set(admin.auth);
const names = (res) => res.body.items.map((i) => i.name.replace(`${tag} `, ''));

describe('access', () => {
  test('anonymous gets 401 and a normal user gets 403', async () => {
    expect((await api().get('/api/v1/admin/products')).status).toBe(401);
    expect((await api().get('/api/v1/admin/products').set(user.auth)).status).toBe(403);
    expect((await api().get(`/api/v1/admin/products/${hidden.id}`).set(user.auth)).status).toBe(403);
  });
});

describe('GET /admin/products', () => {
  test('includes hidden products, while the public list does not', async () => {
    const res = await list();
    expect(res.status).toBe(200);
    expect(res.body.pagination.total).toBe(3);

    const pub = await api().get(`/api/v1/products?search=${tag}`);
    expect(pub.body.pagination.total).toBe(2);
  });

  test('status filter', async () => {
    expect((await list('&status=active')).body.pagination.total).toBe(2);
    const inactive = await list('&status=inactive');
    expect(names(inactive)).toEqual(['Hidden']);
    expect(inactive.body.items[0].isActive).toBe(false);
  });

  test('category filter by slug and by id; an unknown category is empty', async () => {
    expect(names(await list(`&category=${cat2.slug}`))).toEqual(['Hidden']);
    expect(names(await list(`&category=${cat2.id}`))).toEqual(['Hidden']);
    expect((await list('&category=no-such-category')).body.items).toEqual([]);
  });

  test('sorting by name, lowest stock and price', async () => {
    expect(names(await list('&sort=name'))).toEqual(['Alpha', 'Beta', 'Hidden']);
    expect(names(await list('&sort=stock_asc'))).toEqual(['Beta', 'Alpha', 'Hidden']); // 0, 5, 9
    expect(names(await list('&sort=price_desc'))).toEqual(['Hidden', 'Beta', 'Alpha']);
  });

  test('search is case-insensitive and regex characters are literal', async () => {
    const hit = await api().get(`/api/v1/admin/products?search=${tag.toLowerCase()}`).set(admin.auth);
    expect(hit.body.pagination.total).toBe(3);

    const regex = await api().get(`/api/v1/admin/products?search=${encodeURIComponent('.*')}`).set(admin.auth);
    expect(regex.body.pagination.total).toBe(0);
  });

  test('pagination', async () => {
    const p1 = await list('&sort=name&limit=2&page=1');
    const p2 = await list('&sort=name&limit=2&page=2');
    expect(p1.body.items).toHaveLength(2);
    expect(p2.body.items).toHaveLength(1);
    expect(p1.body.pagination).toMatchObject({ total: 3, totalPages: 2 });
  });

  test('items carry the populated category and image ids, but never publicId', async () => {
    const item = (await list('&sort=name')).body.items[0];
    expect(item.category.slug).toBe(cat1.slug);
    expect(Array.isArray(item.images)).toBe(true);
    expect(JSON.stringify(item)).not.toMatch(/publicId/);
  });

  test.each(['status=bogus', 'sort=bogus', 'limit=100', 'limit=0', 'page=0', 'page=1&page=2'])(
    'bad query "%s" is a 400',
    async (q) => {
      expect((await api().get(`/api/v1/admin/products?${q}`).set(admin.auth)).status).toBe(400);
    }
  );
});

describe('GET /admin/products/:id', () => {
  test('returns a hidden product that the public route refuses', async () => {
    const res = await api().get(`/api/v1/admin/products/${hidden.id}`).set(admin.auth);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ id: hidden.id, isActive: false, price: 3000, stock: 9 });
    expect(res.body.category.slug).toBe(cat2.slug);

    expect((await api().get(`/api/v1/products/${hidden.id}`)).status).toBe(404);
  });

  test('invalid id is 400, unknown id is 404', async () => {
    expect((await api().get('/api/v1/admin/products/abc').set(admin.auth)).status).toBe(400);
    expect((await api().get(`/api/v1/admin/products/${h.ZERO_ID}`).set(admin.auth)).status).toBe(404);
  });
});