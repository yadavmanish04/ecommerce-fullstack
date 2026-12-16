import { formatPrice } from './format';

export const ORDERS_PAGE_SIZE = 10;
export const ORDER_STATUSES = ['pending_payment', 'paid', 'shipped', 'delivered', 'cancelled'];

const STATUS = {
  pending_payment: { label: 'Awaiting payment', tone: 'warn' },
  paid: { label: 'Paid', tone: 'ok' },
  shipped: { label: 'Shipped', tone: 'info' },
  delivered: { label: 'Delivered', tone: 'ok' },
  cancelled: { label: 'Cancelled', tone: 'danger' },
};

const PAYMENT = {
  unpaid: 'Not paid yet',
  paid: 'Paid',
  refund_pending: 'Refund in progress',
  refunded: 'Refunded',
  refund_failed: 'Refund delayed',
};

export const statusInfo = (status) => STATUS[status] ?? { label: String(status), tone: 'info' };
export const paymentInfo = (status) => ({ label: PAYMENT[status] ?? String(status) });

// "65f1...c0d1" -> "A8B9C0D1" (customer ko poori 24-character id nahi dikhate)
export const orderShortId = (id) => String(id ?? '').slice(-8).toUpperCase();

export function isExpired(order, now = Date.now()) {
  const t = Date.parse(order?.expiresAt);
  return Number.isFinite(t) && t <= now;
}

// Ye sirf UI ke liye hai. Phone ki ghadi galat ho to bhi server asli faisla karta hai
export const canPay = (order, now = Date.now()) =>
  order?.status === 'pending_payment' && !isExpired(order, now);

export const canCancel = (order) => order?.status === 'pending_payment' || order?.status === 'paid';

export function formatCountdown(ms) {
  if (!Number.isFinite(ms) || ms <= 0) return '0:00';
  const total = Math.floor(ms / 1000);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = String(total % 60).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
}

export function itemsSummary(order) {
  const items = order?.items ?? [];
  if (items.length === 0) return '';
  return items.length === 1 ? items[0].name : `${items[0].name} + ${items.length - 1} more`;
}

// Order page ka sabse upar wala message
export function orderBanner(order, { now = Date.now(), confirming = false } = {}) {
  const { status, payment } = order;

  if (status === 'pending_payment') {
    if (confirming) {
      return {
        tone: 'info',
        title: 'Confirming your payment…',
        text: 'This usually takes a few seconds. Please do not pay again.',
      };
    }
    if (isExpired(order, now)) {
      return {
        tone: 'warn',
        title: 'This order has expired',
        text: 'Unpaid orders are cancelled automatically. Please place a new order.',
      };
    }
    const left = order.expiresAt ? formatCountdown(Date.parse(order.expiresAt) - now) : null;
    return {
      tone: 'warn',
      title: 'Payment pending',
      text: left
        ? `Complete your payment within ${left} to keep these items reserved for you.`
        : 'Complete your payment to confirm your order.',
    };
  }

  if (status === 'paid') {
    return { tone: 'ok', title: 'Payment received', text: 'Thank you! We are getting your order ready.' };
  }
  if (status === 'shipped') return { tone: 'info', title: 'Your order is on its way', text: '' };
  if (status === 'delivered') return { tone: 'ok', title: 'Delivered', text: 'We hope you enjoy your purchase.' };

  if (status === 'cancelled') {
    switch (payment?.status) {
      case 'refunded':
        return {
          tone: 'info',
          title: 'Order cancelled',
          text: `Your payment of ${formatPrice(order.totalAmount)} has been refunded.`,
        };
      case 'refund_pending':
        return {
          tone: 'info',
          title: 'Refund in progress',
          text: 'Your order was cancelled and the refund has been started. It can take a few days to reach your account.',
        };
      case 'refund_failed':
        return {
          tone: 'warn',
          title: 'Refund delayed',
          text: 'Your order was cancelled. We could not complete the refund automatically and will retry. Contact support if it takes long.',
        };
      default:
        return {
          tone: 'info',
          title: 'Order cancelled',
          text: 'No payment has been taken for this order. If money was deducted, it will be refunded automatically.',
        };
    }
  }

  return { tone: 'info', title: statusInfo(status).label, text: '' };
}

// ----- Orders list: URL se filters -----

export function readOrderFilters(params) {
  const rawPage = params.get('page') ?? '';
  const page = /^\d+$/.test(rawPage) && Number(rawPage) >= 1 ? Math.min(Number(rawPage), 100000) : 1;
  const status = params.get('status');
  return { page, status: ORDER_STATUSES.includes(status) ? status : '' };
}

export function toOrderApiParams({ page, status }) {
  const p = new URLSearchParams();
  if (status) p.set('status', status);
  p.set('page', String(page));
  p.set('limit', String(ORDERS_PAGE_SIZE));
  return p;
}