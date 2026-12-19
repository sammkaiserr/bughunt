import { HttpError } from '../utils/httpError.js';
export const requireRole = role => (req, res, next) =>
  req.user?.role === role
    ? next()
    : next(new HttpError(403, 'FORBIDDEN', 'Insufficient permissions'));
