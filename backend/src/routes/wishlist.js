import { Router } from 'express';
import { z } from 'zod';
import { db } from '../db/connection.js';
import { auth } from '../middleware/auth.js';
import { HttpError } from '../utils/httpError.js';

const r = Router();
r.use(auth);

r.get('/', (req, res) => {
  const userId = Number(req.user.sub);
  const items = db
    .prepare(
      `SELECT w.id, w.product_id, w.created_at, p.name, p.price_cents, p.stock, p.category, p.image_url 
       FROM wishlists w 
       JOIN products p ON p.id = w.product_id 
       WHERE w.user_id = ? 
       ORDER BY w.created_at DESC`
    )
    .all(userId);

  res.json({ items });
});

r.post('/', (req, res, next) => {
  const parsed = z.object({ productId: z.number().int().positive() }).safeParse(req.body);
  if (!parsed.success) {
    return next(new HttpError(400, 'VALIDATION_ERROR', 'Valid productId is required'));
  }

  const { productId } = parsed.data;
  const product = db.prepare('SELECT id FROM products WHERE id=?').get(productId);
  if (!product) {
    return next(new HttpError(404, 'NOT_FOUND', 'Product not found'));
  }

  const userId = Number(req.user.sub);
  const createdAt = new Date().toISOString();

  try {
    const info = db
      .prepare('INSERT INTO wishlists(user_id, product_id, created_at) VALUES(?,?,?)')
      .run(userId, productId, createdAt);

    const item = db.prepare('SELECT * FROM wishlists WHERE id=?').get(info.lastInsertRowid);
    res.status(201).json({ item });
  } catch (e) {
    if (e.code === 'SQLITE_CONSTRAINT_UNIQUE' || e.message?.includes('UNIQUE')) {
      const existing = db
        .prepare('SELECT * FROM wishlists WHERE user_id=? AND product_id=?')
        .get(userId, productId);
      return res.status(200).json({ item: existing });
    }
    next(e);
  }
});

r.delete('/:productId', (req, res, next) => {
  const productId = Number(req.params.productId);
  if (!Number.isSafeInteger(productId) || productId <= 0) {
    return next(new HttpError(404, 'NOT_FOUND', 'Product not found'));
  }

  db.prepare('DELETE FROM wishlists WHERE user_id=? AND product_id=?').run(Number(req.user.sub), productId);
  res.status(204).end();
});

export default r;

