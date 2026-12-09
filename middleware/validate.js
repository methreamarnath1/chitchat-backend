const AppError = require('../utils/AppError');

const objectIdRegex = /^[a-f\d]{24}$/i;

function parseOrThrow(schema, data) {
  const result = schema.safeParse(data ?? {});
  if (!result.success) {
    throw new AppError(
      400,
      'Validation failed',
      result.error.issues.map((i) => ({ field: i.path.join('.'), message: i.message }))
    );
  }
  return result.data;
}

// Express middleware: validates req.body / req.query / req.params against a zod schema.
const validate = (schema, source = 'body') => (req, res, next) => {
  try {
    req[source] = parseOrThrow(schema, req[source]);
    next();
  } catch (err) {
    next(err);
  }
};

function assertObjectId(value) {
  if (typeof value !== 'string' || !objectIdRegex.test(value)) {
    throw new AppError(400, 'Invalid id');
  }
}

module.exports = { validate, parseOrThrow, assertObjectId, objectIdRegex };
