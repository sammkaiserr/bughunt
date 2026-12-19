import { Router } from 'express';
import { z } from 'zod';
import { db } from '../db/connection.js';
import { auth } from '../middleware/auth.js';
import { requireRole } from '../middleware/requireRole.js';
import { HttpError } from '../utils/httpError.js';

const r = Router();
const compactDto = 'id, name, price_cents, stock, category, image_url AS thumbnail';

let categoryCache = null;
let categoryCachedAt = 0;

export function getCachedCategories() {
  if (!categoryCache || Date.now() - categoryCachedAt > 30000) {
    categoryCache = db
      .prepare('SELECT DISTINCT category FROM products WHERE category IS NOT NULL ORDER BY category ASC')
      .all()
      .map(x => x.category);
    categoryCachedAt = Date.now();
  }
  return [...categoryCache];
}

export function invalidateCategoryCache() {
  categoryCache = null;
  categoryCachedAt = 0;
}

r.get('/', (req, res, next) => {
  try {
    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 20));
    const offset = (page - 1) * limit;

    const rawQ = String(req.query.q || '').trim();
    const where = [];
    const args = [];

    if (rawQ) {
      const escaped = rawQ.replace(/\\/g, '\\\\').replace(/%/g, '\\%').replace(/_/g, '\\_');
      where.push("(name LIKE ? ESCAPE '\\' COLLATE NOCASE OR description LIKE ? ESCAPE '\\' COLLATE NOCASE)");
      args.push(`%${escaped}%`, `%${escaped}%`);
    }

    if (req.query.category) {
      where.push('category = ?');
      args.push(String(req.query.category).trim());
    }

    if (req.query.minPrice !== undefined && req.query.minPrice !== '') {
      const parsedMin = Number(req.query.minPrice);
      if (Number.isFinite(parsedMin)) {
        where.push('price_cents >= ?');
        args.push(Math.max(0, Math.floor(parsedMin)));
      }
    }

    if (req.query.maxPrice !== undefined && req.query.maxPrice !== '') {
      const parsedMax = Number(req.query.maxPrice);
      if (Number.isFinite(parsedMax)) {
        where.push('price_cents <= ?');
        args.push(Math.max(0, Math.floor(parsedMax)));
      }
    }

    const sortMap = {
      price_asc: 'price_cents ASC',
      price_desc: 'price_cents DESC',
      name: 'name COLLATE NOCASE ASC',
      newest: 'created_at DESC, id DESC',
    };
    const sortClause = sortMap[req.query.sort] || 'created_at DESC, id DESC';

    const whereClause = where.length ? ' WHERE ' + where.join(' AND ') : '';

    const countRow = db.prepare(`SELECT COUNT(*) AS total FROM products${whereClause}`).get(...args);
    const total = countRow ? countRow.total : 0;

    const items = db
      .prepare(`SELECT ${compactDto} FROM products${whereClause} ORDER BY ${sortClause} LIMIT ? OFFSET ?`)
      .all(...args, limit, offset);

    res.json({ items, page, limit, total });
  } catch (e) {
    next(e);
  }
});

r.get('/categories', (req, res) => {
  res.json({ items: getCachedCategories() });
});

r.get('/:id', (req, res, next) => {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id <= 0) {
    return next(new HttpError(404, 'NOT_FOUND', 'Product not found'));
  }

  const p = db.prepare('SELECT * FROM products WHERE id=?').get(id);
  if (!p) {
    return next(new HttpError(404, 'NOT_FOUND', 'Product not found'));
  }

  res.json({ product: p });
});

const productSchema = z.object({
  name: z.string().trim().min(1).max(200),
  description: z.string().default(''),
  price_cents: z.number().int().nonnegative(),
  stock: z.number().int().nonnegative(),
  category: z.string().trim().min(1).max(100),
  image_url: z.string().nullable().optional(),
});

r.post('/', auth, requireRole('admin'), (req, res, next) => {
  const parsed = productSchema.safeParse(req.body);
  if (!parsed.success) {
    return next(new HttpError(400, 'VALIDATION_ERROR', 'Invalid product data', parsed.error.flatten()));
  }

  const { name, description, price_cents, stock, category, image_url } = parsed.data;
  const createdAt = new Date().toISOString();

  const info = db
    .prepare(
      'INSERT INTO products(name, description, price_cents, stock, category, image_url, created_at) VALUES(?,?,?,?,?,?,?)'
    )
    .run(name, description, price_cents, stock, category, image_url || null, createdAt);

  invalidateCategoryCache();

  const product = db.prepare('SELECT * FROM products WHERE id=?').get(info.lastInsertRowid);
  res.status(201).json({ product });
});

r.put('/:id', auth, requireRole('admin'), (req, res, next) => {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id <= 0) {
    return next(new HttpError(404, 'NOT_FOUND', 'Product not found'));
  }

  const parsed = productSchema.safeParse(req.body);
  if (!parsed.success) {
    return next(new HttpError(400, 'VALIDATION_ERROR', 'Invalid product data', parsed.error.flatten()));
  }

  const { name, description, price_cents, stock, category, image_url } = parsed.data;

  const result = db
    .prepare(
      'UPDATE products SET name=?, description=?, price_cents=?, stock=?, category=?, image_url=? WHERE id=?'
    )
    .run(name, description, price_cents, stock, category, image_url || null, id);

  if (result.changes === 0) {
    return next(new HttpError(404, 'NOT_FOUND', 'Product not found'));
  }

  invalidateCategoryCache();

  const product = db.prepare('SELECT * FROM products WHERE id=?').get(id);
  res.json({ product });
});

r.delete('/:id', auth, requireRole('admin'), (req, res, next) => {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id <= 0) {
    return next(new HttpError(404, 'NOT_FOUND', 'Product not found'));
  }

  try {
    const deleteTx = db.transaction(() => {
      const existing = db.prepare('SELECT id FROM products WHERE id=?').get(id);
      if (!existing) {
        throw new HttpError(404, 'NOT_FOUND', 'Product not found');
      }

      const inOrder = db.prepare('SELECT 1 FROM order_items WHERE product_id=? LIMIT 1').get(id);
      if (inOrder) {
        throw new HttpError(
          409,
          'PRODUCT_IN_USE',
          'Cannot delete product because it is referenced by existing orders'
        );
      }

      db.prepare('DELETE FROM cart_items WHERE product_id=?').run(id);
      db.prepare('DELETE FROM reviews WHERE product_id=?').run(id);
      db.prepare('DELETE FROM products WHERE id=?').run(id);
    });

    deleteTx();
    invalidateCategoryCache();
    res.status(204).end();
  } catch (e) {
    next(e);
  }
});

export default r;
