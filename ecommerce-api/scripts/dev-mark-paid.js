const mongoose = require('mongoose');
const env = require('../src/config/env');
const connectDB = require('../src/config/db');
const Order = require('../src/models/Order');

async function main() {
  if (env.NODE_ENV === 'production') throw new Error('Not allowed in production');

  const id = process.argv[2];
  if (!/^[a-f\d]{24}$/i.test(id || '')) throw new Error('Usage: npm run dev:mark-paid -- ORDER_ID');

  await connectDB();
  const order = await Order.findOneAndUpdate(
    { _id: id, status: 'pending_payment' },
    { $set: { status: 'paid' }, $push: { statusHistory: { status: 'paid', at: new Date(), by: null } } },
    { new: true }
  );
  console.log(order ? `Order ${id} marked as paid (DEV ONLY)` : 'Order not found or not pending_payment');
  await mongoose.connection.close();
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});