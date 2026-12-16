const money = (fractionDigits) =>
  new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: fractionDigits,
    maximumFractionDigits: fractionDigits,
  });

const whole = money(0);
const withPaise = money(2);

// Backend paise deta hai: 79900 -> "₹799", 79950 -> "₹799.50", 12340000 -> "₹1,23,400"
export function formatPrice(paise) {
  if (!Number.isFinite(paise)) return '';
  return paise % 100 === 0 ? whole.format(paise / 100) : withPaise.format(paise / 100);
}

export function stockInfo(stock) {
  if (!Number.isFinite(stock) || stock <= 0) {
    return { label: 'Out of stock', tone: 'danger', inStock: false };
  }
  if (stock <= 5) return { label: `Only ${stock} left`, tone: 'warn', inStock: true };
  return { label: 'In stock', tone: 'ok', inStock: true };
}

export function formatDate(iso) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' });
}

export function formatDateTime(iso) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}