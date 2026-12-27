const authService = require('../services/auth.service');

exports.signup = async (req, res) => {
  const result = await authService.signup(req.body);
  res.status(201).json(result);
};

exports.login = async (req, res) => {
  res.json(await authService.login(req.body));
};

exports.me = (req, res) => {
  res.json({ user: req.user });
};

exports.google = async (req, res) => {
  res.json(await authService.googleLogin(req.body));
};

exports.forgotPassword = async (req, res) => {
  await authService.forgotPassword(req.body);
  res.json({ message: 'If that account exists, a reset link has been sent.' });
};

exports.resetPassword = async (req, res) => {
  await authService.resetPassword(req.body);
  res.json({ message: 'Password updated. Please log in.' });
};