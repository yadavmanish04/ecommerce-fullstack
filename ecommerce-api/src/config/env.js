require("dotenv").config({ quiet: true });
const { z } = require("zod");

const optionalText = z.string().trim().optional();
const emptyToUndefined = (v) => (v === "" ? undefined : v);
const limit = (n) => z.coerce.number().int().min(1).max(100000).default(n);

const schema = z
  .object({
    NODE_ENV: z
      .enum(["development", "production", "test"])
      .default("development"),
    PORT: z.coerce.number().default(4000),
    MONGO_URI: z.string().min(1, "MONGO_URI is required"),
    JWT_SECRET: z.string().min(32, "JWT_SECRET must be at least 32 characters"),
    JWT_EXPIRES_IN: z.string().default("7d"),
    CORS_ORIGIN: z.string().default("http://localhost:5173"),
    GOOGLE_CLIENT_ID: z.string().optional(),
    BREVO_API_KEY: z.string().optional(),
    EMAIL_FROM: z.string().optional(),
    CLIENT_URL: z.string().default("http://localhost:5173"),

    CLOUDINARY_CLOUD_NAME: optionalText,
    CLOUDINARY_API_KEY: optionalText,
    CLOUDINARY_API_SECRET: optionalText,

    PAYMENT_GATEWAY: z.enum(["razorpay", "mock"]).default("razorpay"),
    RAZORPAY_KEY_ID: optionalText,
    RAZORPAY_KEY_SECRET: optionalText,
    RAZORPAY_WEBHOOK_SECRET: optionalText,
    ORDER_EXPIRY_MINUTES: z.coerce.number().int().min(1).max(1440).default(30),
    TRUST_PROXY_HOPS: z.coerce.number().int().min(0).max(5).default(1),
    STATS_CACHE_TTL_SECONDS: z.coerce
      .number()
      .int()
      .min(0)
      .max(3600)
      .optional(),

    LOG_LEVEL: z.preprocess(
      emptyToUndefined,
      z
        .enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"])
        .optional(),
    ),

    // Na do to: production mein on, baaki jagah off
    RATE_LIMIT_ENABLED: z.preprocess(
      emptyToUndefined,
      z
        .enum(["true", "false"])
        .transform((v) => v === "true")
        .optional(),
    ),
    RATE_LIMIT_WINDOW_MINUTES: z.coerce
      .number()
      .int()
      .min(1)
      .max(1440)
      .default(15),
    RATE_LIMIT_API_MAX: limit(300),
    RATE_LIMIT_AUTH_MAX: limit(20),
    RATE_LIMIT_LOGIN_FAIL_MAX: limit(5),
    RATE_LIMIT_CHECKOUT_MAX: limit(30),
  })
  .superRefine((cfg, ctx) => {
    const fail = (field, message) =>
      ctx.addIssue({ code: "custom", path: [field], message });

    if (cfg.NODE_ENV === "production") {
      if (cfg.PAYMENT_GATEWAY === "mock") {
        fail(
          "PAYMENT_GATEWAY",
          "The mock gateway is not allowed in production",
        );
      }
      if (cfg.CORS_ORIGIN.split(",").some((o) => o.trim() === "*")) {
        fail("CORS_ORIGIN", 'CORS_ORIGIN cannot be "*" in production');
      }
      if (/^put_a_long|change_?me|secret_here/i.test(cfg.JWT_SECRET)) {
        fail("JWT_SECRET", "JWT_SECRET looks like a placeholder");
      }
    }
  });

const parsed = schema.safeParse(process.env);

if (!parsed.success) {
  console.error("Invalid environment variables:");
  for (const issue of parsed.error.issues) {
    console.error(`  - ${issue.path.join(".")}: ${issue.message}`);
  }
  process.exit(1);
}

module.exports = parsed.data;
