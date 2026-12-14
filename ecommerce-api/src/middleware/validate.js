module.exports = (schema) => (req, res, next) => {
  const result = schema.safeParse(req.body ?? {});
  if (!result.success) return next(result.error); // errorHandler ZodError ko 400 bana dega
  req.body = result.data; // saaf aur transformed data (trim, lowercase)
  next();
};