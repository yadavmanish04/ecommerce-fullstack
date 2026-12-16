import { describe, expect, it } from 'vitest';
import {
  hasActiveFilters,
  pageWindow,
  parsePriceInput,
  readFilters,
  toApiParams,
  toSearch,
  updateParams,
} from '../lib/productFilters';

const read = (init = '') => readFilters(new URLSearchParams(init));
const asObject = (params) => Object.fromEntries(params);

describe('readFilters', () => {
  it('uses defaults for an empty URL', () => {
    expect(read()).toEqual({ search: '', category: '', sort: 'newest', page: 1, min: null, max: null });
  });

  it('reads valid values', () => {
    expect(read('search=mouse&category=books&sort=price_asc&page=3&min=500&max=2000.50')).toEqual({
      search: 'mouse',
      category: 'books',
      sort: 'price_asc',
      page: 3,
      min: 500,
      max: 2000.5,
    });
  });

  it.each(['abc', '0', '-2', '1.5', '', '2abc'])('falls back to page 1 for page=%s', (page) => {
    expect(read({ page }).page).toBe(1);
  });

  it('caps absurd page numbers', () => {
    expect(read({ page: '99999999999999999999' }).page).toBe(100000);
  });

  it('ignores an unknown sort', () => {
    expect(read({ sort: 'bogus' }).sort).toBe('newest');
  });

  it('trims and limits the search text', () => {
    expect(read({ search: '  hi  ' }).search).toBe('hi');
    expect(read({ search: 'x'.repeat(150) }).search).toHaveLength(100);
  });

  it.each(['abc', '-5', '1e3', '12.345', '1000001'])('drops the invalid price %s', (min) => {
    expect(read({ min }).min).toBeNull();
  });

  it('swaps min and max when they are the wrong way round', () => {
    expect(read('min=900&max=100')).toMatchObject({ min: 100, max: 900 });
  });
});

describe('toApiParams', () => {
  const base = { search: '', category: '', sort: 'newest', page: 1, min: null, max: null };

  it('sends only what is needed', () => {
    expect(asObject(toApiParams(base))).toEqual({ sort: 'newest', page: '1', limit: '12' });
  });

  it('converts rupees to paise without float errors', () => {
    const p = asObject(toApiParams({ ...base, min: 499.5, max: 1.15 }));
    expect(p.minPrice).toBe('49950');
    expect(p.maxPrice).toBe('115');
  });

  it('passes search, category and a custom limit', () => {
    const p = asObject(toApiParams({ ...base, search: 'usb', category: 'books', page: 4 }, 4));
    expect(p).toMatchObject({ search: 'usb', category: 'books', page: '4', limit: '4' });
  });
});

describe('updateParams', () => {
  it('sets, deletes and resets the page', () => {
    const next = updateParams(new URLSearchParams('category=books&page=3'), { sort: 'price_asc' });
    expect(asObject(next)).toEqual({ category: 'books', sort: 'price_asc' });
  });

  it('keeps the page when the page itself is being changed', () => {
    const next = updateParams(new URLSearchParams('category=books'), { page: 2 });
    expect(asObject(next)).toEqual({ category: 'books', page: '2' });
  });

  it('removes a key for null, undefined and empty values', () => {
    const next = updateParams(new URLSearchParams('a=1&b=2&c=3'), { a: null, b: undefined, c: '' });
    expect(next.toString()).toBe('');
  });

  it('does not touch the original', () => {
    const original = new URLSearchParams('page=2');
    updateParams(original, { sort: 'name' });
    expect(original.toString()).toBe('page=2');
  });
});

describe('small helpers', () => {
  it('toSearch adds the question mark only when needed', () => {
    expect(toSearch(new URLSearchParams())).toBe('');
    expect(toSearch(new URLSearchParams('a=1'))).toBe('?a=1');
  });

  it('hasActiveFilters ignores sort and page', () => {
    expect(hasActiveFilters(read('sort=name&page=2'))).toBe(false);
    expect(hasActiveFilters(read('search=a'))).toBe(true);
    expect(hasActiveFilters(read('min=0'))).toBe(true);
  });

  it('parsePriceInput', () => {
    expect(parsePriceInput('')).toEqual({ ok: true, value: null });
    expect(parsePriceInput(' 500 ')).toEqual({ ok: true, value: 500 });
    expect(parsePriceInput('499.50')).toEqual({ ok: true, value: 499.5 });
    expect(parsePriceInput('499.999').ok).toBe(false);
    expect(parsePriceInput('abc').ok).toBe(false);
    expect(parsePriceInput('-5').ok).toBe(false);
    expect(parsePriceInput('1000000').ok).toBe(true);
    expect(parsePriceInput('1000001').ok).toBe(false);
  });
});

describe('pageWindow', () => {
  it.each([
    [1, 1, [1]],
    [1, 3, [1, 2, 3]],
    [4, 6, [1, 2, 3, 4, 5, 6]],
    [1, 10, [1, 2, 'gap', 10]],
    [3, 10, [1, 2, 3, 4, 'gap', 10]],
    [5, 10, [1, 'gap', 4, 5, 6, 'gap', 10]],
    [10, 10, [1, 'gap', 9, 10]],
    [1, 0, []],
  ])('page %i of %i', (current, total, expected) => {
    expect(pageWindow(current, total)).toEqual(expected);
  });
});