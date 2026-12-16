import { describe, expect, it } from 'vitest';
import { fieldErrorsFrom, validateAuth } from '../lib/validation';

const ok = { name: 'Asha', email: 'asha@example.com', password: 'Password123' };

describe('validateAuth', () => {
  it('accepts good signup and login values', () => {
    expect(validateAuth(ok, 'signup')).toEqual({});
    expect(validateAuth({ ...ok, name: '' }, 'login')).toEqual({});
  });

  it('reports every bad signup field at once', () => {
    const errors = validateAuth({ name: ' ', email: 'bad', password: '123' }, 'signup');
    expect(Object.keys(errors).sort()).toEqual(['email', 'name', 'password']);
  });

  it('limits the name length', () => {
    expect(validateAuth({ ...ok, name: 'a'.repeat(51) }, 'signup').name).toMatch(/too long/);
  });

  it('counts password BYTES (bcrypt limit), not characters', () => {
    const euros = '€'.repeat(25); // 25 characters, 75 bytes
    expect(validateAuth({ ...ok, password: euros }, 'signup').password).toMatch(/too long/);
  });

  it('login only needs a password to be present', () => {
    expect(validateAuth({ ...ok, password: '' }, 'login').password).toBe('Password is required');
    expect(validateAuth({ ...ok, password: 'x' }, 'login').password).toBeUndefined();
  });
});

describe('fieldErrorsFrom', () => {
  it('turns server details into a field map, first error wins', () => {
    const error = {
      details: [
        { field: 'email', message: 'Invalid email address' },
        { field: 'email', message: 'second' },
        { field: 'name', message: 'Too long' },
      ],
    };
    expect(fieldErrorsFrom(error)).toEqual({ email: 'Invalid email address', name: 'Too long' });
  });

  it('is safe with anything else', () => {
    expect(fieldErrorsFrom(null)).toEqual({});
    expect(fieldErrorsFrom({ details: 'nope' })).toEqual({});
    expect(fieldErrorsFrom({ details: [null, { message: 'no field' }] })).toEqual({});
  });
});