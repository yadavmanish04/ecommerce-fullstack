const { z } = require('zod');

// Base fields bina defaults ke (update ke liye partial() safe rahe)
const fields = {
  name: z.string().trim().min(2, 'Name must be at least 2 characters').max(50, 'Name is too long'),
  description: z.string().trim().max(300, 'Description is too long'),
};

const createCategorySchema = z.object({
  name: fields.name,
  description: fields.description.default(''),
});

const updateCategorySchema = z
  .object(fields)
  .partial()
  .refine((d) => Object.keys(d).length > 0, 'Provide at least one field to update');

module.exports = { createCategorySchema, updateCategorySchema };