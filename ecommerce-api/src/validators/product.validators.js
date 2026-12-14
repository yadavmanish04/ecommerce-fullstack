const { z } = require('zod');

const objectId = z.string().regex(/^[a-f\d]{24}$/i, 'Invalid id');

// Base fields: koi default nahi (warna partial update mein defaults lag jayenge)
const fields = {
  name: z.string().trim().min(2, 'Name must be at least 2 characters').max(120, 'Name is too long'),
  description: z.string().trim().max(5000, 'Description is too long'),
  price: z
    .number()
    .int('Price must be a whole number (in paise)')
    .min(1, 'Price must be at least 1 paisa')
    .max(100_000_000, 'Price is too high'),
  stock: z
    .number()
    .int('Stock must be a whole number')
    .min(0, 'Stock cannot be negative')
    .max(1_000_000, 'Stock is too high'),
  category: objectId,
  isActive: z.boolean(),
};

const createProductSchema = z.object({
  ...fields,
  description: fields.description.default(''),
  stock: fields.stock.default(0),
  isActive: fields.isActive.default(true),
});

const updateProductSchema = z
  .object(fields)
  .partial()
  .refine((d) => Object.keys(d).length > 0, 'Provide at least one field to update');

// GET /products?search=&category=&minPrice=&maxPrice=&sort=&page=&limit=
const listProductsQuery = z
  .object({
    search: z.string().trim().max(100).optional(),
    category: z.string().trim().max(100).optional(), // id ya slug
    minPrice: z.coerce.number().int().min(0).optional(),
    maxPrice: z.coerce.number().int().min(0).optional(),
    sort: z.enum(['newest', 'price_asc', 'price_desc', 'name']).default('newest'),
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(50).default(12),
  })
  .refine(
    (d) => d.minPrice === undefined || d.maxPrice === undefined || d.minPrice <= d.maxPrice,
    { message: 'minPrice cannot be greater than maxPrice', path: ['minPrice'] }
  );

module.exports = { createProductSchema, updateProductSchema, listProductsQuery };