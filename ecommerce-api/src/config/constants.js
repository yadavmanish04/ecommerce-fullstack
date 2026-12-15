const ORDER_STATUSES = ['pending_payment', 'paid', 'shipped', 'delivered', 'cancelled'];

const ORDER_TRANSITIONS = {
  pending_payment: ['paid', 'cancelled'],
  paid: ['shipped', 'cancelled'],
  shipped: ['delivered'],
  delivered: [],
  cancelled: [],
};

// Revenue = wo orders jinka paisa aaya aur wapas nahi gaya
const REVENUE_STATUSES = ['paid', 'shipped', 'delivered'];

module.exports = {
  CART: {
    MAX_PER_ITEM: 10,
    MAX_LINES: 20,
  },
  SHIPPING: {
    FREE_ABOVE: 49900,
    FLAT_FEE: 4900,
  },
  ORDER_STATUSES,
  ORDER_TRANSITIONS,
  REVENUE_STATUSES,
};