export const PAGE_SIZE = 12;

export const SORTS = [
  { value: 'newest', label: 'Newest' },
  { value: 'price_asc', label: 'Price: low to high' },
  { value: 'price_desc', label: 'Price: high to low' },
  { value: 'name', label: 'Name (A-Z)' },
];

export const DEFAULT_FILTERS = { search: '', category: '', sort: 'newest', page: 1, min: null, max: null };

const SORT_VALUES = new Set(SORTS.map((s) => s.value));
const MAX_RUPEES = 1_000_000; // backend ki max price ₹10,00,000 hai
const MAX_PAGE = 100_000;

// "500" ya "499.50" -> number. Kuch aur -> null
function parseRupees(text) {
  if (!/^\d+(\.\d{1,2})?$/.test(text)) return null;
  const value = Number(text);
  return value <= MAX_RUPEES ? value : null;
}

// Input box ka text: khaali theek hai (value null), kharab text nahi
export function parsePriceInput(text) {
  const s = String(text ?? '').trim();
  if (s === '') return { ok: true, value: null };
  const value = parseRupees(s);
  return value === null ? { ok: false, value: null } : { ok: true, value };
}

// URL kuch bhi ho sakta hai (user khud edit kar sakta hai). Yahan saaf karke hi aage jaate hain
export function readFilters(params) {
  const rawPage = params.get('page') ?? '';
  const page = /^\d+$/.test(rawPage) && Number(rawPage) >= 1 ? Math.min(Number(rawPage), MAX_PAGE) : 1;

  const sortParam = params.get('sort');
  let min = parseRupees(params.get('min') ?? '');
  let max = parseRupees(params.get('max') ?? '');
  if (min !== null && max !== null && min > max) [min, max] = [max, min];

  return {
    search: (params.get('search') ?? '').trim().slice(0, 100),
    category: (params.get('category') ?? '').trim().slice(0, 100),
    sort: SORT_VALUES.has(sortParam) ? sortParam : 'newest',
    page,
    min,
    max,
  };
}

// Screen ke filters (rupees) -> backend ki query (paise)
export function toApiParams(filters, limit = PAGE_SIZE) {
  const p = new URLSearchParams();
  if (filters.search) p.set('search', filters.search);
  if (filters.category) p.set('category', filters.category);
  if (filters.min !== null) p.set('minPrice', String(Math.round(filters.min * 100)));
  if (filters.max !== null) p.set('maxPrice', String(Math.round(filters.max * 100)));
  p.set('sort', filters.sort);
  p.set('page', String(filters.page));
  p.set('limit', String(limit));
  return p;
}

// Filter badalne par page 1 par wapas (jab tak changes mein page khud na ho)
export function updateParams(current, changes, { resetPage = true } = {}) {
  const next = new URLSearchParams(current);
  for (const [key, value] of Object.entries(changes)) {
    if (value === null || value === undefined || value === '') next.delete(key);
    else next.set(key, String(value));
  }
  if (resetPage && !('page' in changes)) next.delete('page');
  return next;
}

export function toSearch(params) {
  const s = params.toString();
  return s ? `?${s}` : '';
}

export const hasActiveFilters = (f) => Boolean(f.search || f.category || f.min !== null || f.max !== null);

// [1, 'gap', 4, 5, 6, 'gap', 20]
export function pageWindow(current, total, radius = 1) {
  if (total < 1) return [];

  const pages = new Set([1, total]);
  for (let i = current - radius; i <= current + radius; i++) {
    if (i >= 1 && i <= total) pages.add(i);
  }

  const sorted = [...pages].sort((a, b) => a - b);
  const out = [];
  sorted.forEach((p, i) => {
    if (i > 0) {
      const gap = p - sorted[i - 1];
      if (gap === 2) out.push(sorted[i - 1] + 1); // sirf ek page chhoota ho to seedha dikha do
      else if (gap > 2) out.push('gap');
    }
    out.push(p);
  });
  return out;
}