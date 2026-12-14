const AppError = require('../utils/AppError');

module.exports = (param = 'id') => (req, res, next) => {
  if (!/^[a-f\d]{24}$/i.test(req.params[param])) {
    throw new AppError('Invalid id', 400);
  }
  next();
};