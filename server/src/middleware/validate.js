/**
 * Validates and replaces req[source] with the parsed (typed, defaulted) value from a zod schema.
 * Validation failures become 400 responses through the error handler.
 */
function validate(schema, source = 'body') {
  return (req, _res, next) => {
    const result = schema.safeParse(req[source] ?? {});
    if (!result.success) return next(result.error);
    if (source === 'query') {
      // req.query is a getter in Express 5, so store the parsed copy separately.
      req.validatedQuery = result.data;
    } else {
      req[source] = result.data;
    }
    return next();
  };
}

module.exports = validate;
