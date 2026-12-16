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

export const PHONE_RE = /^[6-9]\d{9}$/;
export const PIN_RE = /^[1-9]\d{5}$/;

export const ADDRESS_FIELDS = ['fullName', 'phone', 'line1', 'line2', 'city', 'state', 'postalCode'];
export const EMPTY_ADDRESS = Object.fromEntries(ADDRESS_FIELDS.map((f) => [f, '']));

// Backend ke rules ka aaina. Ye sirf UX ke liye hai, asli jaanch server karta hai
export function validateAddress(v) {
  const e = {};
  const fullName = v.fullName.trim();
  const line1 = v.line1.trim();
  const city = v.city.trim();
  const state = v.state.trim();

  if (fullName.length < 2) e.fullName = 'Enter the full name';
  else if (fullName.length > 80) e.fullName = 'Name is too long (max 80 characters)';

  if (!PHONE_RE.test(v.phone.trim())) e.phone = 'Enter a valid 10-digit mobile number';

  if (line1.length < 3) e.line1 = 'Enter the street address';
  else if (line1.length > 120) e.line1 = 'Address is too long (max 120 characters)';

  if (v.line2.trim().length > 120) e.line2 = 'Address is too long (max 120 characters)';

  if (city.length < 2) e.city = 'Enter the city';
  else if (city.length > 60) e.city = 'City is too long';

  if (state.length < 2) e.state = 'Enter the state';
  else if (state.length > 60) e.state = 'State is too long';

  if (!PIN_RE.test(v.postalCode.trim())) e.postalCode = 'Enter a valid 6-digit PIN code';

  return e;
}

export const cleanAddress = (v) =>
  Object.fromEntries(ADDRESS_FIELDS.map((f) => [f, String(v[f] ?? '').trim()]));

// Server ke "shippingAddress.phone" jaise fields -> { phone: message }
export function addressErrorsFrom(error) {
  const out = {};
  for (const [field, message] of Object.entries(fieldErrorsFrom(error))) {
    const m = /^shippingAddress\.(.+)$/.exec(field);
    if (m && ADDRESS_FIELDS.includes(m[1])) out[m[1]] = message;
  }
  return out;
}