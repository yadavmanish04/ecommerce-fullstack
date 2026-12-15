const AppError = require('../utils/AppError');

module.exports = (req, res, next) => {
  const key = req.get('Idempotency-Key');

  if (!key) throw new AppError('Idempotency-Key header is required', 400);
  if (!/^[A-Za-z0-9_-]{8,100}$/.test(key)) {
    throw new AppError(
      'Idempotency-Key must be 8-100 characters (letters, numbers, - and _)',
      400
    );
  }

  req.idempotencyKey = key;
  next();
};