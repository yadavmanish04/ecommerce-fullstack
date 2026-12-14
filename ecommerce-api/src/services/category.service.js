const Category = require('../models/Category');
const Product = require('../models/Product');
const AppError = require('../utils/AppError');
const { uniqueSlug } = require('../utils/slugify');

exports.list = () => Category.find().sort({ name: 1 });

exports.create = async (data) => {
  const slug = await uniqueSlug(Category, data.name);
  return Category.create({ ...data, slug });
};

// Slug kabhi nahi badalta (purane links na tutein)
exports.update = async (id, data) => {
  const category = await Category.findById(id);
  if (!category) throw new AppError('Category not found', 404);

  category.set(data);
  await category.save();
  return category;
};

exports.remove = async (id) => {
  const category = await Category.findById(id);
  if (!category) throw new AppError('Category not found', 404);

  if (await Product.exists({ category: id })) {
    throw new AppError('Category still has products. Move or remove them first', 409);
  }
  await category.deleteOne();
};