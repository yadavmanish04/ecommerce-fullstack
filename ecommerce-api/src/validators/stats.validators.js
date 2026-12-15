const { z } = require('zod');
const { parseISTDay } = require('../utils/dates');

const day = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use the format YYYY-MM-DD')
  .refine((s) => parseISTDay(s) !== null, 'Not a real calendar date');

const rangeFields = { from: day.optional(), to: day.optional() };

const overviewQuery = z.object(rangeFields);

const salesQuery = z.object({
  ...rangeFields,
  interval: z.enum(['day', 'month']).default('day'),
});

const topProductsQuery = z.object({
  ...rangeFields,
  by: z.enum(['revenue', 'units']).default('revenue'),
  limit: z.coerce.number().int().min(1).max(20).default(5),
});

const lowStockQuery = z.object({
  threshold: z.coerce.number().int().min(0).max(1000).default(5),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

module.exports = { overviewQuery, salesQuery, topProductsQuery, lowStockQuery };