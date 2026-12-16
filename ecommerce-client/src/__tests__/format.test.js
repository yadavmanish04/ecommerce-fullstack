import { describe, expect, it } from 'vitest';
import { formatDate, formatPrice, stockInfo } from '../lib/format';

describe('formatPrice', () => {
  it('shows whole rupees without decimals', () => {
    expect(formatPrice(79900)).toBe('₹799');
  });

  it('shows paise when there are any', () => {
    expect(formatPrice(79950)).toBe('₹799.50');
  });

  it('uses Indian digit grouping', () => {
    expect(formatPrice(12340000)).toBe('₹1,23,400');
  });

  it('returns an empty string for bad input', () => {
    expect(formatPrice(undefined)).toBe('');
    expect(formatPrice(null)).toBe('');
    expect(formatPrice(NaN)).toBe('');
  });
});

describe('stockInfo', () => {
  it('flags out of stock', () => {
    expect(stockInfo(0)).toMatchObject({ label: 'Out of stock', tone: 'danger', inStock: false });
    expect(stockInfo(undefined).inStock).toBe(false);
  });

  it('warns when 5 or fewer are left', () => {
    expect(stockInfo(3)).toMatchObject({ label: 'Only 3 left', tone: 'warn', inStock: true });
    expect(stockInfo(5).tone).toBe('warn');
  });

  it('is plain "In stock" above 5', () => {
    expect(stockInfo(6)).toMatchObject({ label: 'In stock', tone: 'ok', inStock: true });
  });
});

describe('formatDate', () => {
  it('formats a date and survives garbage', () => {
    expect(formatDate('2026-12-11T12:00:00Z')).toBe('11 December 2026');
    expect(formatDate('not a date')).toBe('');
  });
});