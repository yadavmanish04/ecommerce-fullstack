// validate(schema)           -> req.body validate, req.body ko saaf data se badal deta hai
// validate(schema, 'query')  -> req.query validate, result req.valid.query mein
module.exports = (schema, source = 'body') => (req, res, next) => {
  const result = schema.safeParse(req[source] ?? {});
  if (!result.success) return next(result.error);

  if (source === 'body') {
    req.body = result.data;
  } else {
    // Express 5 mein req.query read-only hai, isliye alag jagah rakhte hain
    req.valid = { ...req.valid, [source]: result.data };
  }
  next();
};