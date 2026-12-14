const { z } = require('zod');
const { CART } = require('../config/constants');

const objectId = z.string().regex(/^[a-f\d]{24}$/i, 'Invalid id');

const quantity = z
  .number()
  .int('Quantity must be a whole number')
  .min(1, 'Quantity must be at least 1')
  .max(CART.MAX_PER_ITEM, `You can buy at most ${CART.MAX_PER_ITEM} of one product`);

// POST /cart/items: quantity na ho to 1. "price" jaisi koi bhi extra field apne aap gir jati hai
const addItemSchema = z.object({
  productId: objectId,
  quantity: quantity.default(1),
});

// PATCH /cart/items/:productId: exact quantity set karta hai
const updateItemSchema = z.object({ quantity });

module.exports = { addItemSchema, updateItemSchema };