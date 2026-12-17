import { describe, expect, it } from 'vitest';
import { formatCompactPrice, formatPeriod, niceScale } from '../lib/charts';
import {
  addDays, daysBetween, formatDay, intervalFor, isRealDay, istToday, matchingPreset, presetRange, readRange,
} from '../lib/dates';

const TODAY = '2026-12-11';
const read = (q) => readRange(new URLSearchParams(q), TODAY);

describe('IST dates', () => {
  it('istToday follows India time, not UTC', () => {
    expect(istToday(Date.parse('2026-12-10T18:29:59Z'))).toBe('2026-12-10');
    expect(istToday(Date.parse('2026-12-10T18:30:00Z'))).toBe('2026-12-11');
    expect(istToday(Date.parse('2026-12-10T20:00:00Z'))).toBe('2026-12-11');
  });

  it('isRealDay', () => {
    expect(isRealDay('2024-02-29')).toBe(true);
    for (const bad of ['2023-02-29', '2024-13-01', '2024-1-1', '', null, undefined, 'abc']) {
      expect(isRealDay(bad)).toBe(false);
    }
  });

  it('addDays and daysBetween (both days counted)', () => {
    expect(addDays('2024-02-28', 2)).toBe('2024-03-01');
    expect(addDays('2024-03-01', -1)).toBe('2024-02-29');
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(daysBetween('2026-12-01', '2026-12-07')).toBe(7);
    expect(daysBetween('2026-12-01', '2026-12-01')).toBe(1);
    expect(daysBetween('2024-02-28', '2024-03-01')).toBe(3);
  });

  it('formatDay survives garbage', () => {
    expect(formatDay('2026-12-11')).toBe('11 Dec 2026');
    expect(formatDay('garbage')).toBe('garbage');
  });
});

describe('presets and ranges', () => {
  it('presetRange', () => {
    expect(presetRange('7d', TODAY)).toEqual({ from: '2026-12-05', to: TODAY });
    expect(presetRange('30d', TODAY)).toEqual({ from: '2026-11-12', to: TODAY });
    expect(presetRange('90d', TODAY)).toEqual({ from: '2026-09-13', to: TODAY });
    expect(presetRange('month', TODAY)).toEqual({ from: '2026-12-01', to: TODAY });
    expect(presetRange('unknown', TODAY)).toEqual(presetRange('30d', TODAY));
  });

  it('matchingPreset', () => {
    expect(matchingPreset({ from: '2026-12-05', to: TODAY }, TODAY)).toBe('7d');
    expect(matchingPreset({ from: '2026-12-02', to: TODAY }, TODAY)).toBeNull();
  });

  it('readRange accepts a good range and falls back to 30 days for anything odd', () => {
    expect(read('from=2026-12-01&to=2026-12-07')).toEqual({ from: '2026-12-01', to: '2026-12-07' });
    expect(read('from=2025-12-31&to=2026-12-31')).toEqual({ from: '2025-12-31', to: '2026-12-31' }); // exactly 366 days

    const fallback = presetRange('30d', TODAY);
    expect(read('')).toEqual(fallback);
    expect(read('from=abc&to=2026-12-10')).toEqual(fallback);
    expect(read('from=2026-12-10')).toEqual(fallback);
    expect(read('from=2026-12-10&to=2026-12-01')).toEqual(fallback);
    expect(read('from=2025-01-01&to=2026-12-31')).toEqual(fallback);
  });

  it('long ranges switch to monthly buckets', () => {
    expect(intervalFor({ from: '2026-09-10', to: '2026-12-10' })).toBe('day'); // 92 din
    expect(intervalFor({ from: '2026-09-09', to: '2026-12-10' })).toBe('month'); // 93 din
  });
});

describe('chart maths', () => {
  it('niceScale gives round axis numbers', () => {
    expect(niceScale(23000)).toEqual({ top: 30000, step: 10000, ticks: [0, 10000, 20000, 30000] });
    expect(niceScale(100)).toEqual({ top: 100, step: 50, ticks: [0, 50, 100] });
    expect(niceScale(7).ticks).toEqual([0, 2, 4, 6, 8]);
  });

  it.each([0, NaN, -5, undefined])('niceScale(%s) is safe', (v) => {
    expect(niceScale(v)).toEqual({ top: 0, step: 0, ticks: [0] });
  });

  it.each([1, 7, 99, 100, 101, 5000, 23000, 999999, 123456789])('niceScale(%i): top covers the data, ticks are evenly spaced', (max) => {
    const { top, ticks } = niceScale(max);
    expect(top).toBeGreaterThanOrEqual(max);
    expect(ticks[0]).toBe(0);
    expect(ticks.at(-1)).toBe(top);
    const gaps = new Set(ticks.slice(1).map((t, i) => Math.round((t - ticks[i]) * 1e6)));
    expect(gaps.size).toBe(1);
  });

  it.each([
    [0, '₹0'], [NaN, '₹0'], [-100, '₹0'],
    [50000, '₹500'], [99900, '₹999'],
    [100000, '₹1K'], [150000, '₹1.5K'],
    [10000000, '₹1L'], [25000000, '₹2.5L'],
    [1000000000, '₹1Cr'],
  ])('formatCompactPrice(%s) = %s', (paise, label) => {
    expect(formatCompactPrice(paise)).toBe(label);
  });

  it('formatPeriod', () => {
    expect(formatPeriod('2026-12-05')).toBe('5 Dec');
    expect(formatPeriod('2026-03-01')).toBe('1 Mar');
    expect(formatPeriod('2026-12')).toBe('Dec 2026');
    expect(formatPeriod('garbage')).toBe('garbage');
    expect(formatPeriod('2026-13')).toBe('2026-13');
  });
});