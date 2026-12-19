import { HttpError } from '../utils/httpError.js';
export const validate = schema => (req, res, next) => {
  const parsed = schema.safeParse({ body: req.body, params: req.params, query: req.query });
  if (!parsed.success)
    return next(
      new HttpError(400, 'VALIDATION_ERROR', 'Request validation failed', parsed.error.flatten())
    );
  req.validated = parsed.data;
  next();
};
