const ORDER_STATUSES = ['pending_payment', 'paid', 'shipped', 'delivered', 'cancelled'];

// key = abhi ki halat, value = jahan ja sakta hai
const ORDER_TRANSITIONS = {
  pending_payment: ['paid', 'cancelled'],
  paid: ['shipped', 'cancelled'],
  shipped: ['delivered'],
  delivered: [],
  cancelled: [],
};

module.exports = {
  CART: {
    MAX_PER_ITEM: 10,
    MAX_LINES: 20,
  },
  SHIPPING: {
    FREE_ABOVE: 49900, // paise: ₹499 ya usse upar free
    FLAT_FEE: 4900,    // paise: warna ₹49
  },
  ORDER_STATUSES,
  ORDER_TRANSITIONS,
};