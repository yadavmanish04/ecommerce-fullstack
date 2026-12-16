const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const connectDB = require('../src/config/db'); // iske through .env load hoti hai
const User = require('../src/models/User');

async function main() {
  const name = process.env.ADMIN_NAME || 'Admin';
  const email = (process.env.ADMIN_EMAIL || '').trim().toLowerCase();
  const password = process.env.ADMIN_PASSWORD || '';
  const reset = process.argv.includes('--reset-password');

  if (!email) throw new Error('Set ADMIN_EMAIL in .env');
  if (password.length < 12) throw new Error('ADMIN_PASSWORD must be at least 12 characters');

  await connectDB();

  const existing = await User.findOne({ email });

  if (!existing) {
    await User.create({
      name,
      email,
      password: await bcrypt.hash(password, 10),
      role: 'admin', // sirf yahan, seed script mein
    });
    console.log(`Admin created: ${email}`);
  } else {
    const update = {};
    const changes = [];

    if (existing.role !== 'admin') {
      update.role = 'admin';
      changes.push('promoted to admin');
    }
    if (reset) {
      update.password = await bcrypt.hash(password, 10);
      changes.push('password reset');
    }

    if (changes.length) {
      await User.updateOne({ _id: existing._id }, { $set: update });
      console.log(`${email}: ${changes.join(', ')}`);
    } else {
      console.log(`Admin already exists: ${email} (use --reset-password to change the password)`);
    }
  }

  await mongoose.connection.close();
}

main().catch((err) => {
  console.error('Seed failed:', err.message);
  process.exit(1);
});