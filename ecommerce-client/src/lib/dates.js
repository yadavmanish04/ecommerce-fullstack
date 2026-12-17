const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
export const MAX_RANGE_DAYS = 366;

// Abhi India mein kaunsi tareekh hai: 'YYYY-MM-DD'
export const istToday = (now = Date.now()) => new Date(now + IST_OFFSET_MS).toISOString().slice(0, 10);

export function isRealDay(str) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(str ?? '');
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const date = new Date(Date.UTC(y, mo - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === mo - 1 && date.getUTCDate() === d;
}

export function addDays(day, n) {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d) + n * DAY_MS).toISOString().slice(0, 10);
}

// Dono din gine jaate hain: 1 Dec se 7 Dec = 7
export function daysBetween(from, to) {
  const [fy, fm, fd] = from.split('-').map(Number);
  const [ty, tm, td] = to.split('-').map(Number);
  return Math.round((Date.UTC(ty, tm - 1, td) - Date.UTC(fy, fm - 1, fd)) / DAY_MS) + 1;
}

export function formatDay(day) {
  if (!isRealDay(day)) return String(day);
  const [y, m, d] = day.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d, 12)).toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

export const RANGE_PRESETS = [
  { id: '7d', label: 'Last 7 days' },
  { id: '30d', label: 'Last 30 days' },
  { id: '90d', label: 'Last 90 days' },
  { id: 'month', label: 'This month' },
];

export function presetRange(id, today = istToday()) {
  if (id === 'month') return { from: `${today.slice(0, 7)}-01`, to: today };
  const days = { '7d': 7, '30d': 30, '90d': 90 }[id] ?? 30;
  return { from: addDays(today, -(days - 1)), to: today };
}

export function matchingPreset(range, today = istToday()) {
  const found = RANGE_PRESETS.find((p) => {
    const r = presetRange(p.id, today);
    return r.from === range.from && r.to === range.to;
  });
  return found?.id ?? null;
}

// URL user ke haath mein hai: kuch bhi galat ho to default (aakhri 30 din)
export function readRange(params, today = istToday()) {
  const from = params.get('from');
  const to = params.get('to');

  if (!isRealDay(from) || !isRealDay(to) || from > to) return presetRange('30d', today);
  if (daysBetween(from, to) > MAX_RANGE_DAYS) return presetRange('30d', today);
  return { from, to };
}

// Lambi range par mahine ke bucket, warna din ke
export const intervalFor = (range) => (daysBetween(range.from, range.to) > 92 ? 'month' : 'day');