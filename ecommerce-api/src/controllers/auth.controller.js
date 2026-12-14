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