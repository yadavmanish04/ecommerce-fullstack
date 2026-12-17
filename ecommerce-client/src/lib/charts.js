const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

// "Sundar" axis: 23000 tak ka data hai to 0, 10000, 20000, 30000
export function niceScale(maxValue, targetTicks = 4) {
  if (!Number.isFinite(maxValue) || maxValue <= 0) return { top: 0, step: 0, ticks: [0] };

  const raw = maxValue / targetTicks;
  const power = 10 ** Math.floor(Math.log10(raw));
  const n = raw / power;
  const step = (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * power;
  const count = Math.ceil(maxValue / step - 1e-9);

  return { top: count * step, step, ticks: Array.from({ length: count + 1 }, (_, i) => i * step) };
}

// Paise -> chhota rupee label: 150000 -> ₹1.5K, 25000000 -> ₹2.5L (lakh), 1000000000 -> ₹1Cr (crore)
export function formatCompactPrice(paise) {
  if (!Number.isFinite(paise) || paise <= 0) return '₹0';
  const rupees = paise / 100;
  const short = (n, suffix) => `₹${Number(n.toFixed(1))}${suffix}`;

  if (rupees >= 1e7) return short(rupees / 1e7, 'Cr');
  if (rupees >= 1e5) return short(rupees / 1e5, 'L');
  if (rupees >= 1e3) return short(rupees / 1e3, 'K');
  return `₹${Math.round(rupees)}`;
}

// "2026-12-05" -> "5 Dec", "2026-12" -> "Dec 2026" (string se, timezone ka jhanjhat nahi)
export function formatPeriod(period) {
  const m = /^(\d{4})-(\d{2})(?:-(\d{2}))?$/.exec(String(period));
  const month = m ? MONTHS[Number(m[2]) - 1] : null;
  if (!month) return String(period);
  return m[3] ? `${Number(m[3])} ${month}` : `${month} ${m[1]}`;
}