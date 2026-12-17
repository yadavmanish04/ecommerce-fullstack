import { formatDateTime, formatPrice } from './format';

export const ADMIN_PAGE_SIZE = 20;
export const MAX_PRICE_PAISE = 100_000_000; // ₹10,00,000: backend ki seema
export const MAX_STOCK = 1_000_000;

export const IMAGE_LIMITS = {
  types: ['image/jpeg', 'image/png', 'image/webp'],
  maxFileBytes: 5 * 1024 * 1024,
  maxPerUpload: 5,
  maxPerProduct: 8,
};

// ---------- Paisa ----------

// "499" / "499.5" / "499.50" -> 49950. Galat ho to null.
// Float kabhi nahi: 19.99 * 100 = 1998.9999999999998, isliye string se parse
export function rupeesToPaise(text) {
  const m = /^(\d{1,9})(?:\.(\d{1,2}))?$/.exec(String(text ?? '').trim());
  if (!m) return null;
  const paise = Number(m[1]) * 100 + Number((m[2] ?? '').padEnd(2, '0'));
  return paise >= 1 && paise <= MAX_PRICE_PAISE ? paise : null;
}

export function paiseToInput(paise) {
  if (!Number.isInteger(paise)) return '';
  return paise % 100 === 0 ? String(paise / 100) : (paise / 100).toFixed(2);
}

// ---------- Product form ----------

export const categoryIdOf = (product) =>
  product?.category?.id ??
  product?.category?._id ??
  (typeof product?.category === 'string' ? product.category : '');

export const EMPTY_PRODUCT_FORM = { name: '', description: '', price: '', stock: '0', category: '', isActive: true };

export function toFormValues(product) {
  return {
    name: product.name ?? '',
    description: product.description ?? '',
    price: paiseToInput(product.price),
    stock: String(product.stock ?? 0),
    category: categoryIdOf(product),
    isActive: product.isActive !== false,
  };
}

export function validateProductForm(v) {
  const e = {};
  const name = v.name.trim();
  if (name.length < 2) e.name = 'Enter a name (at least 2 characters)';
  else if (name.length > 120) e.name = 'Name is too long (max 120 characters)';

  if (v.description.trim().length > 5000) e.description = 'Description is too long (max 5000 characters)';

  if (rupeesToPaise(v.price) === null) {
    e.price = 'Enter an amount between ₹0.01 and ₹10,00,000, like 499 or 499.50';
  }

  const stock = v.stock.trim();
  if (!/^\d{1,7}$/.test(stock) || Number(stock) > MAX_STOCK) {
    e.stock = 'Enter a whole number from 0 to 1,000,000';
  }

  if (!/^[a-f\d]{24}$/i.test(v.category)) e.category = 'Please choose a category';
  return e;
}

// Form ke text values -> API ke typed values
export function toPayload(v) {
  return {
    name: v.name.trim(),
    description: v.description.trim(),
    price: rupeesToPaise(v.price),
    stock: Number(v.stock.trim()),
    category: v.category,
    isActive: Boolean(v.isActive),
  };
}

// Sirf wahi fields jo form kholne ke baad SACH MEIN badli.
// Live product se compare nahi karte: beech mein bike orders ka stock overwrite ho jata
export function buildPatch(initial, current) {
  const before = toPayload(initial);
  const after = toPayload(current);
  return Object.fromEntries(
    Object.keys(after)
      .filter((key) => after[key] !== before[key])
      .map((key) => [key, after[key]])
  );
}

// ---------- Category form ----------

export function validateCategory(v) {
  const e = {};
  const name = v.name.trim();
  if (name.length < 2 || name.length > 50) e.name = 'Enter a name (2 to 50 characters)';
  if (v.description.trim().length > 300) e.description = 'Description is too long (max 300 characters)';
  return e;
}

// ---------- Images ----------

// Message wapas deta hai, sab theek ho to null
export function validateImageSelection(files, existingCount = 0) {
  const { types, maxFileBytes, maxPerUpload, maxPerProduct } = IMAGE_LIMITS;
  const list = Array.from(files ?? []);

  if (list.length === 0) return 'Choose at least one image';
  if (list.length > maxPerUpload) return `Choose at most ${maxPerUpload} images at a time`;

  const room = maxPerProduct - existingCount;
  if (room <= 0) return `This product already has the maximum of ${maxPerProduct} images`;
  if (list.length > room) {
    return `You can add only ${room} more ${room === 1 ? 'image' : 'images'} to this product (max ${maxPerProduct})`;
  }

  for (const file of list) {
    if (!types.includes(file.type)) return `"${file.name}" is not a JPEG, PNG or WebP image`;
    if (file.size === 0) return `"${file.name}" is empty`;
    if (file.size > maxFileBytes) return `"${file.name}" is larger than 5 MB`;
  }
  return null;
}

// ---------- Orders ----------

// Backend ke ORDER_TRANSITIONS ka aaina. Admin "paid" nahi kar sakta: wo sirf Razorpay se hota hai
export function adminActions(order) {
  switch (order?.status) {
    case 'pending_payment':
      return [
        {
          status: 'cancelled',
          label: 'Cancel order',
          confirm: 'Cancel this order and release the stock?',
          confirmLabel: 'Yes, cancel order',
        },
      ];
    case 'paid':
      return [
        { status: 'shipped', label: 'Mark as shipped' },
        {
          status: 'cancelled',
          label: 'Cancel and refund',
          confirm: 'Cancel this order and refund the customer?',
          confirmLabel: 'Yes, cancel and refund',
        },
      ];
    case 'shipped':
      return [{ status: 'delivered', label: 'Mark as delivered' }];
    default:
      return [];
  }
}

export const canRetryRefund = (order) => order?.payment?.status === 'refund_failed';

export function actorLabel(by, customerId) {
  if (by === null || by === undefined) return 'automatic';
  return by === customerId ? 'customer' : 'staff';
}

// Status badalne ke jawab mein user populate nahi hota (sirf id string), isliye dono sambhalte hain
export const customerOf = (order) =>
  order?.user && typeof order.user === 'object' ? order.user : null;

export function refundNote(order) {
  const p = order?.payment;
  const amount = formatPrice(order?.totalAmount);

  switch (p?.status) {
    case 'refund_pending':
      return { tone: 'info', text: `A refund of ${amount} is in progress. This page refreshes by itself.` };
    case 'refund_failed':
      return {
        tone: 'warn',
        text: 'The refund failed at the payment gateway. Retry it below, or refund it from the Razorpay dashboard.',
      };
    case 'refunded':
      return {
        tone: 'ok',
        text: `${amount} was refunded${p.refundedAt ? ` on ${formatDateTime(p.refundedAt)}` : ''}.`,
      };
    default:
      return null;
  }
}

// ---------- List filters (URL se) ----------

export const PRODUCT_STATUS_FILTERS = [
  { value: 'all', label: 'All products' },
  { value: 'active', label: 'Active' },
  { value: 'inactive', label: 'Hidden' },
];

export const ADMIN_PRODUCT_SORTS = [
  { value: 'newest', label: 'Newest' },
  { value: 'name', label: 'Name (A-Z)' },
  { value: 'price_asc', label: 'Price: low to high' },
  { value: 'price_desc', label: 'Price: high to low' },
  { value: 'stock_asc', label: 'Lowest stock' },
];

export function readAdminProductFilters(params) {
  const rawPage = params.get('page') ?? '';
  const status = params.get('status');
  const sort = params.get('sort');

  return {
    search: (params.get('search') ?? '').trim().slice(0, 100),
    category: (params.get('category') ?? '').trim().slice(0, 100),
    status: PRODUCT_STATUS_FILTERS.some((s) => s.value === status) ? status : 'all',
    sort: ADMIN_PRODUCT_SORTS.some((s) => s.value === sort) ? sort : 'newest',
    page: /^\d+$/.test(rawPage) && Number(rawPage) >= 1 ? Math.min(Number(rawPage), 100000) : 1,
  };
}

export function toAdminProductApiParams(f) {
  const p = new URLSearchParams();
  if (f.search) p.set('search', f.search);
  if (f.category) p.set('category', f.category);
  p.set('status', f.status);
  p.set('sort', f.sort);
  p.set('page', String(f.page));
  p.set('limit', String(ADMIN_PAGE_SIZE));
  return p;
}

export function toAdminOrderApiParams({ page, status }) {
  const p = new URLSearchParams();
  if (status) p.set('status', status);
  p.set('page', String(page));
  p.set('limit', String(ADMIN_PAGE_SIZE));
  return p;
}