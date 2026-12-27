const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const env = require('../config/env');
const User = require('../models/User');
const AppError = require('../utils/AppError');
const { OAuth2Client } = require('google-auth-library');
const googleClient = new OAuth2Client();

const crypto = require('crypto');
const sendEmail = require('../utils/sendEmail');
const sha256 = (v) => crypto.createHash('sha256').update(v).digest('hex');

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
  const ok = await bcrypt.compare(password, user?.password || DUMMY_HASH);

  if (!user?.password || !ok) {
    throw new AppError('Invalid email or password', 401);
  }
  return { token: signToken(user), user };
}

async function googleLogin({ credential }) {
  if (!env.GOOGLE_CLIENT_ID) throw new AppError('Google sign-in is not configured', 503);

  let p;
  try {
    const ticket = await googleClient.verifyIdToken({ idToken: credential, audience: env.GOOGLE_CLIENT_ID });
    p = ticket.getPayload();
  } catch {
    throw new AppError('Google sign-in failed', 401);
  }
  if (!p.email || !p.email_verified) throw new AppError('Google email is not verified', 401);

  const email = p.email.toLowerCase();
  let user = await User.findOne({ googleId: p.sub });
  if (!user) {
    user = await User.findOne({ email });
    if (user) {
      // Link tabhi karo jab Google is email ka asli malik ho
      const trusted = email.endsWith('@gmail.com') || Boolean(p.hd);
      if (!trusted || user.googleId) throw new AppError('Please log in with your password', 409);
      user.googleId = p.sub;
      user.password = undefined;
      user.passwordChangedAt = new Date();
      await user.save();
    } else {
      user = await User.create({ name: (p.name || email.split('@')[0]).slice(0, 50), email, googleId: p.sub });
    }
  }
  return { token: signToken(user), user };
}

async function forgotPassword({ email }) {
  const user = await User.findOne({ email });
  if (!user) return;
  const token = crypto.randomBytes(32).toString('hex');
  await User.updateOne(
    { _id: user._id },
    { resetTokenHash: sha256(token), resetTokenExpires: Date.now() + 15 * 60 * 1000 }
  );
  // not awaited, so response time doesn't reveal whether the account exists
  sendEmail({
    to: email,
    subject: 'Reset your password',
    text: `Reset your password (valid for 15 minutes):\n${env.CLIENT_URL}/reset-password?token=${token}`,
  }).catch((err) => console.error(err.message));
}

async function resetPassword({ token, password }) {
  const user = await User.findOneAndUpdate(
    { resetTokenHash: sha256(token), resetTokenExpires: { $gt: new Date() } },
    { password: await bcrypt.hash(password, 10),passwordChangedAt: new Date(),  $unset: { resetTokenHash: 1, resetTokenExpires: 1 } }
    
  );
  if (!user) throw new AppError('Reset link is invalid or expired', 400);
}

module.exports = { signup, login, googleLogin, forgotPassword, resetPassword };