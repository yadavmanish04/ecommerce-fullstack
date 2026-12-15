const mongoose = require('mongoose');
const crypto = require('crypto');
const env = require('../src/config/env');
const Product = require('../src/models/Product');
const User = require('../src/models/User');
const Order = require('../src/models/Order');

const DEMO_EMAIL = 'demo.customer@example.com';
const DAYS = 45;
const DAY_MS = 24 * 60 * 60 * 1000;

const int = (a, b) => a + Math.floor(Math.random() * (b - a + 1));

function outcome(daysAgo) {
  const r = Math.random();
  if (r < 0.08) return { status: 'cancelled', pay: 'refunded' };
  if (r < 0.12) return { status: 'cancelled', pay: 'unpaid' };
  if (daysAgo === 0 && r < 0.25) return { status: 'pending_payment', pay: 'unpaid' };
  return { status: daysAgo >= 4 ? 'delivered' : daysAgo >= 2 ? 'shipped' : 'paid', pay: 'paid' };
}

async function main() {
  if (env.NODE_ENV === 'production') throw new Error('Not allowed in production');
  await mongoose.connect(env.MONGO_URI);

  let demo = await User.findOne({ email: DEMO_EMAIL });

  if (process.argv.includes('--clear')) {
    if (demo) {
      const res = await Order.deleteMany({ user: demo._id });
      await demo.deleteOne();
      console.log(`Removed ${res.deletedCount} demo orders and the demo user`);
    } else {
      console.log('Nothing to remove');
    }
    return;
  }

  const products = await Product.find({ isActive: true }).limit(30);
  if (products.length < 3) throw new Error('Run "npm run seed:products" first');

  // Is user ka password valid hash nahi hai, isse login nahi ho sakta
  if (!demo) demo = await User.create({ name: 'Demo Customer', email: DEMO_EMAIL, password: 'not-a-real-hash' });

  const docs = [];
  const now = Date.now();

  for (let daysAgo = DAYS; daysAgo >= 0; daysAgo--) {
    for (let i = 0, n = int(0, 6); i < n; i++) {
      const createdAt = new Date(now - daysAgo * DAY_MS - int(0, 80000) * 1000);
      const { status, pay } = outcome(daysAgo);

      const chosen = [...products].sort(() => Math.random() - 0.5).slice(0, int(1, 3));
      const items = chosen.map((p) => {
        const quantity = int(1, 3);
        return { product: p._id, name: p.name, slug: p.slug, image: null, price: p.price, quantity, lineTotal: p.price * quantity };
      });
      const subtotal = items.reduce((s, x) => s + x.lineTotal, 0);
      const shippingFee = subtotal >= 49900 ? 0 : 4900;

      const paidAt = new Date(createdAt.getTime() + 5 * 60 * 1000);
      const payment = { status: pay };
      if (pay !== 'unpaid') {
        payment.razorpayOrderId = `order_seed_${crypto.randomBytes(6).toString('hex')}`;
        payment.razorpayPaymentId = `pay_seed_${crypto.randomBytes(6).toString('hex')}`;
        payment.paidAt = paidAt;
      }
      if (pay === 'refunded') {
        payment.refundId = `rfnd_seed_${crypto.randomBytes(6).toString('hex')}`;
        payment.refundedAt = new Date(paidAt.getTime() + 3600 * 1000);
      }

      docs.push({
        _id: new mongoose.Types.ObjectId(),
        user: demo._id,
        items,
        shippingAddress: { fullName: 'Demo Customer', phone: '9876543210', line1: '1 Demo Street', line2: '', city: 'Pune', state: 'Maharashtra', postalCode: '411001' },
        subtotal,
        shippingFee,
        totalAmount: subtotal + shippingFee,
        status,
        statusHistory: [{ status: 'pending_payment', at: createdAt, by: demo._id }],
        payment,
        expiresAt: new Date(createdAt.getTime() + 30 * 60 * 1000),
        idempotencyKey: `seed-sales-${crypto.randomUUID()}`,
        createdAt,
        updatedAt: createdAt,
        __v: 0,
      });
    }
  }

  await Order.collection.insertMany(docs);
  console.log(`Created ${docs.length} demo orders over the last ${DAYS} days. Remove them with: npm run seed:sales -- --clear`);
}

main()
  .catch((err) => {
    console.error(err.message);
    process.exitCode = 1;
  })
  .finally(() => mongoose.connection.close());