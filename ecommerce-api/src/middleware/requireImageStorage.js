const { isConfigured } = require('../config/cloudinary');
const AppError = require('../utils/AppError');

module.exports = (req, res, next) => {
  if (!isConfigured) {
    throw new AppError('Image uploads are not configured on the server', 503);
  }
  next();
};