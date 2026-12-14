const mongoose = require('mongoose');
const env = require('../src/config/env');
const User = require('../src/models/User');
const Product = require('../src/models/Product');
const Category = require('../src/models/Category');
const { isConfigured, cloudinary } = require('../src/config/cloudinary');

const BASE = `http://localhost:${env.PORT}/api/v1`;
const stamp = Date.now();
const ZERO_ID = '000000000000000000000000';
const N = (s) => `Test ${stamp} ${s}`;

// Chhoti valid 1x1 PNG
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64'
);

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

async function call(method, url, { body, form, token } = {}) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;

  let payload;
  if (form) {
    payload = form; // fetch multipart boundary khud lagata hai
  } else if (body) {
    headers['Content-Type'] = 'application/json';
    payload = JSON.stringify(body);
  }

  const res = await fetch(BASE + url, { method, headers, body: payload });
  const text = await res.text();
  let data = text;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {}
  return { status: res.status, data };
}

function formWith(files, field = 'images') {
  const form = new FormData();
  for (const f of files) form.append(field, new Blob([f.data], { type: f.type }), f.name);
  return form;
}

const pngs = (n = 1) =>
  Array.from({ length: n }, (_, i) => ({ data: PNG, type: 'image/png', name: `p${i}.png` }));

async function run() {
  let r;
  const pass = 'Password123';
  const userEmail = `test_user_${stamp}@example.com`;
  const adminEmail = `test_admin_${stamp}@example.com`;

  // ---------- Setup ----------
  r = await call('POST', '/auth/signup', { body: { name: 'Shopper', email: userEmail, password: pass } });
  const userToken = r.data?.token;
  r = await call('POST', '/auth/signup', { body: { name: 'Boss', email: adminEmail, password: pass } });
  const adminToken = r.data?.token;
  await User.updateOne({ email: adminEmail }, { role: 'admin' });
  check('Test user and admin ready', !!userToken && !!adminToken);

  r = await call('POST', '/categories', { token: adminToken, body: { name: N('Photos') } });
  const category = r.data;
  r = await call('POST', '/products', {
    token: adminToken,
    body: { name: N('Camera'), price: 5000, stock: 5, category: category?.id },
  });
  const product = r.data;
  check('Test product ready (201)', r.status === 201 && !!product?.id, `got ${r.status}`);
  check('New product starts with no images', Array.isArray(product?.images) && product.images.length === 0);

  const url = `/products/${product?.id}/images`;

  // ---------- Access control ----------
  r = await call('POST', url, { form: formWith(pngs()) });
  check('Upload without token (401)', r.status === 401, `got ${r.status}`);

  r = await call('POST', url, { form: formWith(pngs()), token: userToken });
  check('Upload as normal user (403)', r.status === 403, `got ${r.status}`);

  r = await call('POST', '/products/abc/images', { form: formWith(pngs()), token: adminToken });
  check('Upload with invalid product id (400)', r.status === 400, `got ${r.status}`);

  r = await call('DELETE', `${url}/${ZERO_ID}`, { token: userToken });
  check('Delete image as normal user (403)', r.status === 403, `got ${r.status}`);

  if (!isConfigured) {
    r = await call('POST', url, { form: formWith(pngs()), token: adminToken });
    check(
      'Upload without Cloudinary config gives a clear 503',
      r.status === 503 && /not configured/i.test(r.data?.error || ''),
      `got ${r.status} ${r.data?.error}`
    );
    console.log('\n⚠️  Cloudinary keys are not set in .env, so the upload tests were skipped.');
    return;
  }

  // ---------- Validation ----------
  r = await call('POST', url, { body: { hello: 'world' }, token: adminToken });
  check('JSON body instead of a file (400)', r.status === 400, `got ${r.status}`);

  r = await call('POST', url, { form: formWith(pngs(), 'photos'), token: adminToken });
  check('Wrong field name (400)', r.status === 400, `got ${r.status}`);

  r = await call('POST', url, {
    form: formWith([{ data: Buffer.from('hello'), type: 'text/plain', name: 'a.txt' }]),
    token: adminToken,
  });
  check('Non-image file type (400)', r.status === 400, `got ${r.status}`);

  r = await call('POST', url, {
    form: formWith([{ data: Buffer.from('I am not an image'), type: 'image/png', name: 'fake.png' }]),
    token: adminToken,
  });
  check('Fake image (text labelled image/png) is rejected by magic bytes (400)', r.status === 400, `got ${r.status}`);

  r = await call('POST', url, {
    form: formWith([
      { data: Buffer.concat([PNG, Buffer.alloc(5 * 1024 * 1024)]), type: 'image/png', name: 'big.png' },
    ]),
    token: adminToken,
  });
  check('File over 5 MB (413)', r.status === 413, `got ${r.status}`);

  r = await call('POST', url, { form: formWith(pngs(6)), token: adminToken });
  check('More than 5 files at once (400)', r.status === 400, `got ${r.status}`);

  r = await call('POST', `/products/${ZERO_ID}/images`, { form: formWith(pngs()), token: adminToken });
  check('Upload for a missing product (404)', r.status === 404, `got ${r.status}`);

  r = await call('GET', `/products/${product.id}`);
  check('Rejected uploads left the product without images', r.data?.images?.length === 0);

  // ---------- Valid uploads ----------
  r = await call('POST', url, { form: formWith(pngs()), token: adminToken });
  check('Admin uploads 1 image (201)', r.status === 201 && r.data?.images?.length === 1, `got ${r.status} ${JSON.stringify(r.data)}`);
  const img = r.data?.images?.[0];

  check(
    'Image has id and a Cloudinary https URL, publicId is hidden',
    !!img?.id && /^https:\/\/res\.cloudinary\.com\//.test(img?.url || '') && !('publicId' in img) && !('_id' in img)
  );

  const imgRes = await fetch(img.url);
  check(
    'Image URL is publicly reachable (200, image/*)',
    imgRes.status === 200 && (imgRes.headers.get('content-type') || '').startsWith('image/'),
    `got ${imgRes.status}`
  );

  r = await call('GET', `/products/${product.slug}`);
  check('Public product page shows the image', r.data?.images?.length === 1 && r.data.images[0].url === img.url);

  r = await call('POST', url, { form: formWith(pngs(2)), token: adminToken });
  check('Upload 2 more at once (201, total 3)', r.status === 201 && r.data?.images?.length === 3, `got ${r.status}`);

  r = await call('POST', url, { form: formWith(pngs(5)), token: adminToken });
  check('Upload 5 more (201, total 8 = the limit)', r.status === 201 && r.data?.images?.length === 8, `got ${r.status}`);

  r = await call('POST', url, { form: formWith(pngs()), token: adminToken });
  check('9th image is rejected (400)', r.status === 400, `got ${r.status}`);

  r = await call('GET', `/products/${product.id}`);
  check('Still exactly 8 images after the rejected upload', r.data?.images?.length === 8);

  r = await call('PUT', `/products/${product.id}`, {
    token: adminToken,
    body: { price: 6000, images: [{ url: 'https://evil.example/x.png', publicId: 'x' }] },
  });
  check(
    'PUT cannot overwrite images (mass assignment)',
    r.status === 200 && r.data?.images?.length === 8 && !r.data.images.some((i) => i.url.includes('evil.example')),
    `got ${r.status}`
  );

  // ---------- Delete ----------
  const before = await Product.findById(product.id);
  const target = before.images[0];

  r = await call('DELETE', `${url}/${target.id}`, { token: adminToken });
  check('Admin deletes an image (204)', r.status === 204, `got ${r.status}`);

  r = await call('GET', `/products/${product.id}`);
  check(
    'Image removed from the product',
    r.data?.images?.length === 7 && !r.data.images.some((i) => i.id === target.id)
  );

  const gone = await cloudinary.api
    .resource(target.publicId)
    .then(() => false)
    .catch((e) => (e?.error?.http_code ?? e?.http_code) === 404);
  check('Image also deleted from Cloudinary', gone === true);

  r = await call('DELETE', `${url}/${target.id}`, { token: adminToken });
  check('Delete the same image again (404)', r.status === 404, `got ${r.status}`);

  r = await call('DELETE', `${url}/abc`, { token: adminToken });
  check('Delete with invalid image id (400)', r.status === 400, `got ${r.status}`);

  r = await call('DELETE', `/products/${ZERO_ID}/images/${ZERO_ID}`, { token: adminToken });
  check('Delete image of a missing product (404)', r.status === 404, `got ${r.status}`);

  // ---------- Race: 7 images hain, 2 admins ek saath 1-1 image daalte hain, jagah sirf 1 ki hai ----------
  const [a, b] = await Promise.all([
    call('POST', url, { form: formWith(pngs()), token: adminToken }),
    call('POST', url, { form: formWith(pngs()), token: adminToken }),
  ]);
  const codes = [a.status, b.status];
  check(
    'Two parallel uploads for the last slot: exactly one wins',
    codes.filter((s) => s === 201).length === 1 && codes.every((s) => [201, 400, 409].includes(s)),
    `got ${codes}`
  );

  r = await call('GET', `/products/${product.id}`);
  check('The race did not push the product over the limit (8)', r.data?.images?.length === 8, `got ${r.data?.images?.length}`);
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

    // Cloudinary se bhi apni test files hatao
    const prods = await Product.find({ name: re }).select('images');
    const publicIds = prods.flatMap((p) => p.images.map((i) => i.publicId));
    if (isConfigured && publicIds.length) {
      await Promise.allSettled(publicIds.map((id) => cloudinary.uploader.destroy(id)));
    }

    const p = await Product.deleteMany({ name: re });
    const c = await Category.deleteMany({ name: re });
    const u = await User.deleteMany({ email: new RegExp(`^test_(user|admin)_${stamp}@`) });
    console.log(
      `\n(cleanup: ${publicIds.length} Cloudinary images, ${p.deletedCount} products, ${c.deletedCount} categories, ${u.deletedCount} users deleted)`
    );
    await mongoose.connection.close();
  }
  console.log(`Result: ${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}

main();