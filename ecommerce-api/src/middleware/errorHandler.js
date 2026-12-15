const { ZodError } = require('zod');
const env = require('../config/env');
const AppError = require('../utils/AppError');

module.exports = (err, req, res, next) => {
  if (res.headersSent) return next(err);

  let status = err.status || 500;
  let message = err.message;
  let details = err.details;

  if (err.type === 'entity.parse.failed') {
    status = 400;
    message = 'Invalid JSON';
  } else if (err.type === 'entity.too.large') {
    status = 413;
    message = 'Request body too large';
  } else if (err.name === 'MulterError') {
    if (err.code === 'LIMIT_FILE_SIZE') {
      status = 413;
      message = 'File too large (max 5 MB per image)';
    } else {
      status = 400;
      message = 'Invalid upload. Send up to 5 images under the field name "images"';
    }
  } else if (err instanceof ZodError) {
    status = 400;
    message = 'Validation failed';
    details = err.issues.map((i) => ({ field: i.path.join('.'), message: i.message }));
  } else if (err.name === 'ValidationError') {
    status = 400;
    message = 'Validation failed';
    details = Object.values(err.errors).map((e) => ({ field: e.path, message: e.message }));
  } else if (err.name === 'CastError') {
    status = 400;
    message = 'Invalid id';
  } else if (err.code === 11000) {
    status = 409;
    message = 'Duplicate value';
    details = Object.keys(err.keyValue || {}).map((f) => ({ field: f, message: 'already exists' }));
  }

  if (status >= 500) {
    res.err = err; // request log mein asli error + stack jayega (user ko nahi)
    // Anjaani galti ka message chhupao. Hamari apni AppError (jaise 503) ka message safe hai
    if (!(err instanceof AppError)) {
      message = 'Server error';
      details = undefined;
    }
  }

  res.status(status).json({
    error: message,
    ...(details && { details }),
    requestId: req.id, // user ye id batayega, hum logs mein dhundh lenge
    ...(env.NODE_ENV === 'development' && status >= 500 && { stack: err.stack }),
  });
};