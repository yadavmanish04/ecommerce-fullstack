const crypto = require('crypto');
const request = require('supertest');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const app = require('../../src/app');
const User = require('../../src/models/User');
const Product = require('../../src/models/Product');

const api = () => request(app);
const uid = () => crypto.randomBytes(5).toString('hex');
const sorted = (arr) => [...arr].sort((a, b) => a - b);

const PASSWORD = 'Password123';
const ZERO_ID = '000000000000000000000000';
const ADDRESS = {
  fullName: 'Test Buyer',
  phone: '9876543210',
  line1: '12 MG Road',
  city: 'Pune',
  state: 'Maharashtra',
  postalCode: '411001',
};

// Status match na ho to saaf message ke saath fail
function must(res, status) {
  if (res.status !== status) {
    throw new Error(`Expected HTTP ${status} but got ${res.status}: ${JSON.stringify(res.body)}`);
  }
  return res.body;
}

// DB se seedha user (tez, aur rate limiter ko chhoota nahi). Asli signup sirf auth tests mein
async function directUser(tag = 'user', role = 'user') {
  const email = `${tag}_${uid()}@example.com`;
  const user = await User.create({
    name: `Test ${tag}`,
    email,
    password: await bcrypt.hash(PASSWORD, 4),
    role,
  });
  const token = jwt.sign({ sub: user.id }, process.env.JWT_SECRET, {
    algorithm: 'HS256',
    expiresIn: '1h',
  });
  return { email, id: user.id, token, auth: { Authorization: `Bearer ${token}` } };
}

const makeAdmin = () => directUser('admin', 'admin');

async function createCategory(admin, name = `Cat ${uid()}`) {
  return must(await api().post('/api/v1/categories').set(admin.auth).send({ name }), 201);
}

async function createProduct(admin, category, { name = `Prod ${uid()}`, price = 1000, stock = 10, ...rest } = {}) {
  return must(
    await api()
      .post('/api/v1/products')
      .set(admin.auth)
      .send({ name, price, stock, category: category.id, ...rest }),
    201
  );
}

const addToCart = (user, product, quantity = 1) =>
  api().post('/api/v1/cart/items').set(user.auth).send({ productId: product.id, quantity });

const placeOrder = (user, { key = crypto.randomUUID(), address = ADDRESS } = {}) =>
  api().post('/api/v1/orders').set(user.auth).set('Idempotency-Key', key).send({ shippingAddress: address });

// Cart khali karo, product daalo, order do
async function orderFor(user, product, quantity = 1) {
  await api().delete('/api/v1/cart').set(user.auth);
  must(await addToCart(user, product, quantity), 200);
  return must(await placeOrder(user), 201);
}

const stockOf = async (product) => (await Product.findById(product.id).select('stock').lean()).stock;

module.exports = {
  api, uid, sorted, must, PASSWORD, ZERO_ID, ADDRESS,
  directUser, makeAdmin, createCategory, createProduct,
  addToCart, placeOrder, orderFor, stockOf,
};