export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const byteLength = (s) => new TextEncoder().encode(s).length;

export function validateAuth(values, mode) {
  const errors = {};

  if (mode === 'signup') {
    const name = values.name.trim();
    if (!name) errors.name = 'Name is required';
    else if (name.length > 50) errors.name = 'Name is too long (max 50 characters)';
  }

  if (!EMAIL_RE.test(values.email.trim())) errors.email = 'Enter a valid email address';

  if (mode === 'signup') {
    if (values.password.length < 8) errors.password = 'Password must be at least 8 characters';
    else if (byteLength(values.password) > 72) errors.password = 'Password is too long (max 72 bytes)';
  } else if (!values.password) {
    errors.password = 'Password is required';
  }

  return errors;
}

// Server ke details [{ field, message }] -> { field: message }
export function fieldErrorsFrom(error) {
  const out = {};
  if (Array.isArray(error?.details)) {
    for (const d of error.details) {
      if (d && typeof d.field === 'string' && !(d.field in out)) out[d.field] = d.message;
    }
  }
  return out;
}