const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const env = require('../config/env');
const User = require('../models/User');
const AppError = require('../utils/AppError');

// Email na milne par bhi compare chalane ke liye (timing attack se bachav)
const DUMMY_HASH = bcrypt.hashSync('dummy-password-for-timing', 10);

function signToken(user) {
  return jwt.sign({ sub: user.id }, env.JWT_SECRET, {
    algorithm: 'HS256',
    expiresIn: env.JWT_EXPIRES_IN,
  });
}

async function signup({ name, email, password }) {
  const hash = await bcrypt.hash(password, 10);
  // role yahan set hi nahi hota, model ka default 'user' lagta hai
  const user = await User.create({ name, email, password: hash });
  return { token: signToken(user), user };
}

async function login({ email, password }) {
  const user = await User.findOne({ email }).select('+password');
  const ok = await bcrypt.compare(password, user ? user.password : DUMMY_HASH);

  if (!user || !ok) {
    throw new AppError('Invalid email or password', 401);
  }
  return { token: signToken(user), user };
}

module.exports = { signup, login };