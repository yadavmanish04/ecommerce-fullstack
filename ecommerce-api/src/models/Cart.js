const mongoose = require('mongoose');
const { CART } = require('../config/constants');

// Dhyan do: yahan price field hai hi nahi. Price hamesha Product se live aata hai.
const cartItemSchema = new mongoose.Schema(
  {
    product: { type: mongoose.Schema.Types.ObjectId, ref: 'Product', required: true },
    quantity: {
      type: Number,
      required: true,
      min: 1,
      max: CART.MAX_PER_ITEM,
      validate: { validator: Number.isInteger, message: 'quantity must be a whole number' },
    },
  },
  { _id: false } // product hi line ki pehchan hai
);

const cartSchema = new mongoose.Schema(
  {
    // unique: ek user ka ek hi cart (DB level par guarantee)
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
    items: { type: [cartItemSchema], default: [] },
  },
  { timestamps: true }
);

module.exports = mongoose.model('Cart', cartSchema);