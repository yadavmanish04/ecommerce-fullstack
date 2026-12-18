const imageService = require('./image.service');

const MAX_IMAGES = 8;
const Product = require('../models/Product');
const Category = require('../models/Category');
const AppError = require('../utils/AppError');
const escapeRegex = require('../utils/escapeRegex');
const { uniqueSlug } = require('../utils/slugify');

const OBJECT_ID = /^[a-f\d]{24}$/i;

// _id tiebreaker: same price/name wale products ka order pages par stable rahe
const SORTS = {
  newest: { createdAt: -1, _id: -1 },
  price_asc: { price: 1, _id: 1 },
  price_desc: { price: -1, _id: 1 },
  name: { name: 1, _id: 1 },
};

exports.list = async ({ search, category, minPrice, maxPrice, sort, page, limit }) => {
  const filter = { isActive: true }; // public ko sirf active products

  if (search) {
    filter.name = { $regex: escapeRegex(search), $options: 'i' };
  }

  if (category) {
    const cat = await Category.findOne(
      OBJECT_ID.test(category) ? { _id: category } : { slug: category.toLowerCase() }
    ).select('_id');

    if (!cat) {
      return { items: [], pagination: { page, limit, total: 0, totalPages: 0 } };
    }
    filter.category = cat._id;
  }

  if (minPrice !== undefined || maxPrice !== undefined) {
    filter.price = {};
    if (minPrice !== undefined) filter.price.$gte = minPrice;
    if (maxPrice !== undefined) filter.price.$lte = maxPrice;
  }

  const [items, total] = await Promise.all([
    Product.find(filter)
      .populate('category', 'name slug')
      .sort(SORTS[sort])
      .skip((page - 1) * limit)
      .limit(limit),
    Product.countDocuments(filter),
  ]);

  return {
    items,
    pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
  };
};

// id ya slug dono se
exports.getOne = async (idOrSlug) => {
  const filter = OBJECT_ID.test(idOrSlug) ? { _id: idOrSlug } : { slug: idOrSlug };
  const product = await Product.findOne({ ...filter, isActive: true }).populate(
    'category',
    'name slug'
  );
  if (!product) throw new AppError('Product not found', 404);
  return product;
};

exports.create = async (data) => {
  if (!(await Category.exists({ _id: data.category }))) {
    throw new AppError('Category not found', 404);
  }
  const slug = await uniqueSlug(Product, data.name);
  const product = await Product.create({ ...data, slug });
  return product.populate('category', 'name slug');
};

// Slug nahi badalta (SEO aur purane links ke liye)
exports.update = async (id, data) => {
  const product = await Product.findById(id);
  if (!product) throw new AppError('Product not found', 404);

  if (data.category && !(await Category.exists({ _id: data.category }))) {
    throw new AppError('Category not found', 404);
  }

  product.set(data);
  await product.save();
  return product.populate('category', 'name slug');
};

// Soft delete
exports.remove = async (id) => {
  const product = await Product.findByIdAndUpdate(id, { isActive: false });
  if (!product) throw new AppError('Product not found', 404);
};

exports.addImages = async (id, files) => {
  const product = await Product.findById(id).select('images');
  if (!product) throw new AppError('Product not found', 404);

  // Upload se pehle hi check, taaki Cloudinary par bekaar upload na ho
  if (product.images.length + files.length > MAX_IMAGES) {
    throw new AppError(
      `A product can have at most ${MAX_IMAGES} images (it has ${product.images.length})`,
      400
    );
  }

  const uploaded = await imageService.uploadMany(files.map((f) => f.buffer));

  // Atomic: "images.N maujood nahi" = array mein abhi bhi jagah hai.
  // Do admins ek saath aakhri slot maangein to sirf ek jeetega.
  const updated = await Product.findOneAndUpdate(
    { _id: id, [`images.${MAX_IMAGES - files.length}`]: { $exists: false } },
    { $push: { images: { $each: uploaded } } },
    { returnDocument: 'after' }
  ).populate('category', 'name slug');

  if (!updated) {
    // Dusri request pehle nikal gayi. Hamari uploaded files ko hata do (orphan cleanup)
    await imageService.removeMany(uploaded.map((i) => i.publicId));
    throw new AppError('Image limit reached while uploading. Please try again', 409);
  }
  return updated;
};

exports.removeImage = async (id, imageId) => {
  // returnDocument: 'before' = purana document wapas aata hai, jisme publicId milti hai
  const before = await Product.findOneAndUpdate(
    { _id: id, 'images._id': imageId },
    { $pull: { images: { _id: imageId } } },
    { returnDocument: 'before' }
  );
  if (!before) throw new AppError('Image not found', 404);

  const removed = before.images.id(imageId);
  // DB pehle, Cloudinary baad mein. Fail ho to sirf ek bekaar file bachti hai
  await imageService.removeMany([removed.publicId]).catch((err) => {
    console.error('Cloudinary cleanup failed:', err.message);
  });
};

// ---------- Admin: hidden (inactive) products bhi dikhte hain ----------

const ADMIN_SORTS = { ...SORTS, stock_asc: { stock: 1, _id: 1 } };

exports.adminList = async ({ search, category, status, sort, page, limit }) => {
  const filter = {};
  if (status === 'active') filter.isActive = true;
  if (status === 'inactive') filter.isActive = false;
  if (search) filter.name = { $regex: escapeRegex(search), $options: 'i' };

  if (category) {
    const cat = await Category.findOne(
      OBJECT_ID.test(category) ? { _id: category } : { slug: category.toLowerCase() }
    ).select('_id');
    if (!cat) return { items: [], pagination: { page, limit, total: 0, totalPages: 0 } };
    filter.category = cat._id;
  }

  const [items, total] = await Promise.all([
    Product.find(filter)
      .populate('category', 'name slug')
      .sort(ADMIN_SORTS[sort])
      .skip((page - 1) * limit)
      .limit(limit),
    Product.countDocuments(filter),
  ]);

  return { items, pagination: { page, limit, total, totalPages: Math.ceil(total / limit) } };
};

exports.adminGetOne = async (id) => {
  const product = await Product.findById(id).populate('category', 'name slug');
  if (!product) throw new AppError('Product not found', 404);
  return product;
};