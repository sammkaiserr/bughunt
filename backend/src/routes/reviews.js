import { Router } from 'express';
import { z } from 'zod';
import { db } from '../db/connection.js';
import { auth } from '../middleware/auth.js';
import { HttpError } from '../utils/httpError.js';
import { sanitizeText } from '../utils/sanitize.js';
const r = Router();

r.get('/:id/reviews', (req, res, next) => {
  const productId = Number(req.params.id);
  if (!Number.isSafeInteger(productId) || productId <= 0) {
    return next(new HttpError(404, 'NOT_FOUND', 'Product not found'));
  }

  const items = db
    .prepare(
      `SELECT r.id, r.rating, r.body, r.created_at, u.name 
       FROM reviews r 
       JOIN users u ON u.id = r.user_id 
       WHERE r.product_id = ? 
       ORDER BY r.created_at DESC, r.id DESC`
    )
    .all(productId);

  res.json({ items });
});

const reviewSchema = z.object({
  rating: z.number().int().min(1).max(5),
  body: z.string().trim().min(1).max(1000),
});

r.post('/:id/reviews', auth, (req, res, next) => {
  const productId = Number(req.params.id);
  if (!Number.isSafeInteger(productId) || productId <= 0) {
    return next(new HttpError(404, 'NOT_FOUND', 'Product not found'));
  }

  const parsed = reviewSchema.safeParse(req.body);
  if (!parsed.success) {
    return next(new HttpError(400, 'VALIDATION_ERROR', 'Rating must be 1-5 and body 1-1000 characters'));
  }

  const cleanBody = sanitizeText(parsed.data.body, 1000);
  if (!cleanBody) {
    return next(new HttpError(400, 'VALIDATION_ERROR', 'Review body must contain non-empty text'));
  }

  const product = db.prepare('SELECT id FROM products WHERE id=?').get(productId);
  if (!product) {
    return next(new HttpError(404, 'NOT_FOUND', 'Product not found'));
  }

  const userId = Number(req.user.sub);
  const createdAt = new Date().toISOString();

  try {
    const info = db
      .prepare('INSERT INTO reviews(product_id, user_id, rating, body, created_at) VALUES(?,?,?,?,?)')
      .run(productId, userId, parsed.data.rating, cleanBody, createdAt);

    const review = db
      .prepare(
        `SELECT r.id, r.rating, r.body, r.created_at, u.name 
         FROM reviews r 
         JOIN users u ON u.id = r.user_id 
         WHERE r.id = ?`
      )
      .get(info.lastInsertRowid);

    res.status(201).json({ review });
  } catch (e) {
    if (e.code === 'SQLITE_CONSTRAINT_UNIQUE' || e.message?.includes('UNIQUE')) {
      return next(new HttpError(409, 'REVIEW_EXISTS', 'You have already reviewed this product'));
    }
    next(e);
  }
});

export default r;
