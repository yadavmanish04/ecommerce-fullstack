const Cart = require('../models/Cart');
const Product = require('../models/Product');
const AppError = require('../utils/AppError');
const { CART } = require('../config/constants');

const limitFor = (stock) => Math.min(CART.MAX_PER_ITEM, stock);

function limitError(stock) {
  if (stock <= 0) return new AppError('Out of stock', 409);
  if (stock < CART.MAX_PER_ITEM) return new AppError(`Only ${stock} in stock`, 409);
  return new AppError(`You can buy at most ${CART.MAX_PER_ITEM} of one product`, 409);
}

// Sirf active product hi cart mein jaa sakta hai
async function findBuyable(productId) {
  const product = await Product.findOne({ _id: productId, isActive: true }).select('stock');
  if (!product) throw new AppError('Product not found', 404);
  return product;
}

// Cart nahi hai to bana do. Do requests ek saath aayein to ek ko duplicate-key error
// milega (user unique hai), wo theek hai: cart ban chuka hai
async function ensureCart(userId) {
  try {
    await Cart.updateOne({ user: userId }, { $setOnInsert: { items: [] } }, { upsert: true });
  } catch (err) {
    if (err.code !== 11000) throw err;
  }
}

// ---------- View: yahin price aur total nikalte hain ----------

async function buildView(items) {
  const ids = items.map((i) => i.product);
  const products = ids.length
    ? await Product.find({ _id: { $in: ids } }).select('name slug price stock isActive images')
    : [];
  const byId = new Map(products.map((p) => [String(p._id), p]));

  const lines = items.map((item) => {
    const p = byId.get(String(item.product));
    const base = { productId: String(item.product), quantity: item.quantity };

    if (!p || !p.isActive) {
      return {
        ...base,
        name: p?.name ?? 'Unavailable product',
        slug: p?.slug ?? null,
        image: null,
        unitPrice: 0,
        lineTotal: 0,
        stock: 0,
        payable: false,
        issue: 'unavailable',
        message: 'This product is no longer available',
      };
    }

    let issue = null;
    let message = null;
    if (p.stock === 0) {
      issue = 'out_of_stock';
      message = 'Out of stock';
    } else if (p.stock < item.quantity) {
      issue = 'insufficient_stock';
      message = `Only ${p.stock} left`;
    }

    return {
      ...base,
      name: p.name,
      slug: p.slug,
      image: p.images[0]?.url ?? null,
      unitPrice: p.price, // live price
      lineTotal: p.price * item.quantity,
      stock: p.stock,
      payable: issue === null,
      issue,
      message,
    };
  });

  return {
    items: lines,
    itemCount: lines.reduce((n, l) => n + l.quantity, 0),
    // Subtotal mein sirf wahi lines jo abhi kharidi ja sakti hain
    subtotal: lines.filter((l) => l.payable).reduce((sum, l) => sum + l.lineTotal, 0),
    hasIssues: lines.some((l) => !l.payable),
    currency: 'INR', // saare amounts paise mein
  };
}

async function getCart(userId) {
  const cart = await Cart.findOne({ user: userId }).select('items').lean();
  return buildView(cart?.items ?? []);
}

// ---------- Changes ----------

async function addItem(userId, productId, quantity) {
  const product = await findBuyable(productId);
  const limit = limitFor(product.stock);
  if (quantity > limit) throw limitError(product.stock);

  await ensureCart(userId);

  for (let attempt = 0; attempt < 3; attempt++) {
    // 1) Line pehle se hai: quantity badhao, par limit ke andar hi (check + change ek hi step mein)
    const incremented = await Cart.findOneAndUpdate(
      {
        user: userId,
        items: { $elemMatch: { product: productId, quantity: { $lte: limit - quantity } } },
      },
      { $inc: { 'items.$.quantity': quantity } }
    );
    if (incremented) return getCart(userId);

    // 2) Line nahi hai: nayi jodo, par duplicate line nahi, aur cart full nahi
    const pushed = await Cart.findOneAndUpdate(
      {
        user: userId,
        'items.product': { $ne: productId },
        [`items.${CART.MAX_LINES - 1}`]: { $exists: false },
      },
      { $push: { items: { product: productId, quantity } } }
    );
    if (pushed) return getCart(userId);

    // 3) Dono fail hue: wajah dhundo
    const cart = await Cart.findOne({ user: userId }).select('items').lean();
    const line = cart?.items.find((i) => String(i.product) === String(productId));

    if (line) {
      if (line.quantity + quantity > limit) {
        throw new AppError(
          `Cannot add ${quantity} more. You already have ${line.quantity} in your cart (max ${limit})`,
          409
        );
      }
      continue; // race: kisi aur request ne abhi line banayi, dobara try karo
    }

    if ((cart?.items.length ?? 0) >= CART.MAX_LINES) {
      throw new AppError(`Your cart can hold at most ${CART.MAX_LINES} different products`, 409);
    }
  }

  throw new AppError('Your cart is being updated, please try again', 409);
}

// Exact quantity set karta hai (badhata nahi)
async function setQuantity(userId, productId, quantity) {
  const product = await findBuyable(productId);
  if (quantity > limitFor(product.stock)) throw limitError(product.stock);

  const updated = await Cart.findOneAndUpdate(
    { user: userId, 'items.product': productId },
    { $set: { 'items.$.quantity': quantity } }
  );
  if (!updated) throw new AppError('Item is not in your cart', 404);

  return getCart(userId);
}

// Inactive product ko bhi hata sakte hain (isliye findBuyable nahi)
async function removeItem(userId, productId) {
  const updated = await Cart.findOneAndUpdate(
    { user: userId, 'items.product': productId },
    { $pull: { items: { product: productId } } }
  );
  if (!updated) throw new AppError('Item is not in your cart', 404);

  return getCart(userId);
}

async function clear(userId) {
  await Cart.updateOne({ user: userId }, { $set: { items: [] } });
  return getCart(userId);
}

module.exports = { getCart, addItem, setQuantity, removeItem, clear };