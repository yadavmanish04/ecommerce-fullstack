const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const connectDB = require('../src/config/db'); // iske through .env load hoti hai
const User = require('../src/models/User');

async function main() {
  const name = process.env.ADMIN_NAME || 'Admin';
  const email = (process.env.ADMIN_EMAIL || '').trim().toLowerCase();
  const password = process.env.ADMIN_PASSWORD || '';

  if (!email || password.length < 8) {
    throw new Error('Set ADMIN_EMAIL and ADMIN_PASSWORD (min 8 chars) in .env');
  }

  await connectDB();

  const existing = await User.findOne({ email });

  if (existing) {
    if (existing.role === 'admin') {
      console.log(`Admin already exists: ${email}`);
    } else {
      existing.role = 'admin';
      await existing.save();
      console.log(`Existing user promoted to admin: ${email}`);
    }
  } else {
    await User.create({
      name,
      email,
      password: await bcrypt.hash(password, 10),
      role: 'admin', // sirf yahan, seed script mein
    });
    console.log(`Admin created: ${email}`);
  }

  await mongoose.connection.close();
}

main().catch((err) => {
  console.error('Seed failed:', err.message);
  process.exit(1);
});