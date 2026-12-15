const AppError = require('./AppError');

const TIMEZONE = 'Asia/Kolkata';
const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000; // India mein DST nahi, offset hamesha +5:30
const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_RANGE_DAYS = 366;

// 'YYYY-MM-DD' (IST din) -> us din ke 00:00 IST ka asli moment. Asli date na ho to null
function parseISTDay(str) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(str);
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const utc = new Date(Date.UTC(y, mo - 1, d));
  if (utc.getUTCFullYear() !== y || utc.getUTCMonth() !== mo - 1 || utc.getUTCDate() !== d) {
    return null; // jaise 2026-02-30
  }
  return new Date(utc.getTime() - IST_OFFSET_MS);
}

// Kisi bhi moment ka IST din: 'YYYY-MM-DD'
function formatISTDay(date) {
  return new Date(date.getTime() + IST_OFFSET_MS).toISOString().slice(0, 10);
}

// { from, to } ('YYYY-MM-DD', dono optional) -> pakki range
// Default: aakhri 30 din (aaj tak). start inclusive, end exclusive
function resolveRange({ from, to } = {}, { maxDays = MAX_RANGE_DAYS } = {}) {
  const toStr = to ?? formatISTDay(new Date());
  const toDay = parseISTDay(toStr);
  if (!toDay) throw new AppError('"to" is not a valid date', 400);

  const fromStr = from ?? formatISTDay(new Date(toDay.getTime() - 29 * DAY_MS));
  const fromDay = parseISTDay(fromStr);
  if (!fromDay) throw new AppError('"from" is not a valid date', 400);

  if (fromDay > toDay) throw new AppError('"from" cannot be after "to"', 400);

  const days = Math.round((toDay - fromDay) / DAY_MS) + 1;
  if (days > maxDays) throw new AppError(`Date range is too long (max ${maxDays} days)`, 400);

  return { from: fromStr, to: toStr, days, start: fromDay, end: new Date(toDay.getTime() + DAY_MS) };
}

// Chart ke liye saare buckets ('2026-12-01' ya '2026-12'), khaali din bhi
function listBuckets(range, interval) {
  if (interval === 'day') {
    const first = parseISTDay(range.from);
    return Array.from({ length: range.days }, (_, i) =>
      formatISTDay(new Date(first.getTime() + i * DAY_MS))
    );
  }

  const keys = [];
  let [y, m] = range.from.slice(0, 7).split('-').map(Number);
  const [endY, endM] = range.to.slice(0, 7).split('-').map(Number);
  while (y < endY || (y === endY && m <= endM)) {
    keys.push(`${y}-${String(m).padStart(2, '0')}`);
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
  }
  return keys;
}

module.exports = { TIMEZONE, MAX_RANGE_DAYS, parseISTDay, formatISTDay, resolveRange, listBuckets };