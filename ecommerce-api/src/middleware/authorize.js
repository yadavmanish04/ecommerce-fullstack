const AppError = require('../utils/AppError');

// Use: authorize('admin')  ya  authorize('admin', 'manager')
module.exports = (...roles) => (req, res, next) => {
  if (!roles.includes(req.user.role)) {
    throw new AppError('You do not have permission to do this', 403);
  }
  next();
};