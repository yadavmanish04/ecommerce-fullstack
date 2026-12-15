const AppError = require('../utils/AppError');

const BLOCKED_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const MAX_DEPTH = 8;

// Pehla khatarnak key naam wapas deta hai, sab theek ho to null.
// Sirf KEYS dekhte hain, values nahi ({ note: "$100" } bilkul theek hai)
function findUnsafeKey(value, depth = 0) {
  if (value === null || typeof value !== 'object') return null;
  if (depth > MAX_DEPTH) return '(nesting too deep)';

  for (const [key, child] of Object.entries(value)) {
    if (key.startsWith('$') || key.includes('.') || BLOCKED_KEYS.has(key)) return key;
    const bad = findUnsafeKey(child, depth + 1);
    if (bad) return bad;
  }
  return null;
}

function rejectUnsafeKeys(req, res, next) {
  if (findUnsafeKey(req.body) ?? findUnsafeKey(req.query)) {
    throw new AppError('Request contains forbidden field names', 400);
  }
  next();
}

module.exports = rejectUnsafeKeys;
module.exports.findUnsafeKey = findUnsafeKey;