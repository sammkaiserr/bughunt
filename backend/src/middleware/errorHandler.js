import { HttpError } from '../utils/httpError.js';
import { config } from '../config.js';

export function errorHandler(err, req, res, next) {
  if (res.headersSent) return next(err);

  // Check for SQLite busy condition
  if (err?.code === 'SQLITE_BUSY' || err?.message?.includes('SQLITE_BUSY')) {
    res.setHeader('Retry-After', '1');
    return res.status(503).json({
      error: {
        code: 'SERVICE_UNAVAILABLE',
        message: 'Database is currently busy, please retry.',
        requestId: req.id,
      },
    });
  }

  // Handle malformed JSON body
  if (err instanceof SyntaxError && err.status === 400 && 'body' in err) {
    return res.status(400).json({
      error: {
        code: 'BAD_REQUEST',
        message: 'Malformed JSON payload',
        requestId: req.id,
      },
    });
  }

  const status =
    err instanceof HttpError
      ? err.status
      : typeof err?.status === 'number' && err.status >= 400 && err.status < 600
        ? err.status
        : 500;

  const code =
    err instanceof HttpError
      ? err.code
      : err?.code && typeof err.code === 'string' && !err.code.startsWith('SQLITE_')
        ? err.code
        : status === 400
          ? 'BAD_REQUEST'
          : status === 404
            ? 'NOT_FOUND'
            : status === 401
              ? 'UNAUTHORIZED'
              : status === 403
                ? 'FORBIDDEN'
                : status === 409
                  ? 'CONFLICT'
                  : 'INTERNAL_ERROR';

  let message = 'An unexpected error occurred';
  if (err instanceof HttpError || status < 500) {
    message = err.message || 'Request failed';
  } else if (config.NODE_ENV !== 'production' && !err?.message?.includes('SQLITE_')) {
    message = err.message || 'Internal server error';
  }

  const response = {
    error: {
      code,
      message,
      requestId: req.id,
      ...(err.details ? { details: err.details } : {}),
    },
  };

  res.status(status).json(response);
}
