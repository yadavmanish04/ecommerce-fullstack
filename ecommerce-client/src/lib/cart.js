export const MAX_PER_ITEM = 10;
export const FREE_SHIPPING_ABOVE = 49900; // paise (₹499)
export const SHIPPING_FEE = 4900;         // paise (₹49)

export const emptyCart = () => ({
  items: [],
  itemCount: 0,
  subtotal: 0,
  hasIssues: false,
  currency: 'INR',
  unit: 'paise',
});

// Server ka rule: ek product ki max quantity = min(10, stock)
export const maxQuantity = (stock) =>
  Math.max(0, Math.min(MAX_PER_ITEM, Number.isFinite(stock) ? stock : 0));

// Sirf andaza. Asli shipping fee order banate waqt server tay karta hai
export const shippingFor = (subtotal) => (subtotal >= FREE_SHIPPING_ABOVE ? 0 : SHIPPING_FEE);

export const quantityInCart = (cart, productId) =>
  cart?.items?.find((line) => line.productId === productId)?.quantity ?? 0;