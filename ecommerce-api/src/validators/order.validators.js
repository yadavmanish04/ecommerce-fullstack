const { z } = require('zod');
const { ORDER_STATUSES } = require('../config/constants');

const shippingAddress = z.object({
  fullName: z.string().trim().min(2, 'Full name is required').max(80),
  phone: z.string().trim().regex(/^[6-9]\d{9}$/, 'Enter a valid 10-digit mobile number'),
  line1: z.string().trim().min(3, 'Address is required').max(120),
  line2: z.string().trim().max(120).default(''),
  city: z.string().trim().min(2, 'City is required').max(60),
  state: z.string().trim().min(2, 'State is required').max(60),
  postalCode: z.string().trim().regex(/^[1-9]\d{5}$/, 'Enter a valid 6-digit PIN code'),
});

// Sirf address. Items, price, total, status client se kabhi nahi
const createOrderSchema = z.object({ shippingAddress });

const listOrdersQuery = z.object({
  status: z.enum(ORDER_STATUSES).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(10),
});

// Admin 'paid' set nahi kar sakta, wo sirf payment system karega (Phase 7)
const updateStatusSchema = z.object({
  status: z.enum(['shipped', 'delivered', 'cancelled']),
});

module.exports = { createOrderSchema, listOrdersQuery, updateStatusSchema };