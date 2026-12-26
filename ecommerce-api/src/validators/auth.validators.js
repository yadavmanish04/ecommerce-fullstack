const { z } = require('zod');

const email = z.string().trim().toLowerCase().email('Invalid email address');
const googleSchema = z.object({ credential: z.string().min(1).max(4096) });

const signupSchema = z.object({
  name: z.string().trim().min(1, 'Name is required').max(50, 'Name is too long'),
  email,
  password: z
    .string()
    .min(8, 'Password must be at least 8 characters')
    // bcrypt sirf pehle 72 bytes use karta hai
    .refine((v) => Buffer.byteLength(v) <= 72, 'Password is too long (max 72 bytes)'),
});

const loginSchema = z.object({
  email,
  password: z.string().min(1, 'Password is required').max(200),
});

module.exports = { signupSchema, loginSchema, googleSchema };
