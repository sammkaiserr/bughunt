import { Router } from 'express';
import { z } from 'zod';
import { db } from '../db/connection.js';
import { auth } from '../middleware/auth.js';
import { HttpError } from '../utils/httpError.js';
import { calculatePricing } from '../services/pricing.js';
import { findCoupon } from '../services/couponService.js';

const r = Router();
r.use(auth);

export function getCartDetails(userId) {
  let cart = db.prepare('SELECT * FROM carts WHERE user_id=?').get(userId);
  if (!cart) {
    const info = db
      .prepare('INSERT INTO carts(user_id, created_at) VALUES(?,?)')
      .run(userId, new Date().toISOString());
    cart = db.prepare('SELECT * FROM carts WHERE id=?').get(info.lastInsertRowid);
  }

  const items = db
    .prepare(
      `SELECT ci.product_id, ci.quantity, p.name, p.price_cents, p.stock, p.category, p.image_url 
       FROM cart_items ci 
       JOIN products p ON p.id = ci.product_id 
       WHERE ci.cart_id = ? 
       ORDER BY ci.id ASC`
    )
    .all(cart.id);

  const coupon = cart.coupon_code ? findCoupon(cart.coupon_code) : null;
  const pricing = calculatePricing(
    items.map(x => ({ unit_price_cents: x.price_cents, quantity: x.quantity })),
    coupon
  );

  return {
    cart,
    items,
    coupon_code: cart.coupon_code,
    ...pricing,
  };
}

r.get('/', (req, res) => {
  const details = getCartDetails(req.user.sub);
  res.json({
    items: details.items,
    subtotal_cents: details.subtotal_cents,
    discount_cents: details.discount_cents,
    tax_cents: details.tax_cents,
    shipping_cents: details.shipping_cents,
    total_cents: details.total_cents,
    coupon_code: details.coupon_code,
  });
});

const addItemSchema = z.object({
  productId: z.number().int().positive(),
  quantity: z.number().int().min(1).max(99),
});

r.post('/items', (req, res, next) => {
  const parsed = addItemSchema.safeParse(req.body);
  if (!parsed.success) {
    return next(new HttpError(400, 'VALIDATION_ERROR', 'Invalid product id or quantity (must be 1-99)'));
  }

  const { productId, quantity } = parsed.data;

  try {
    const addTx = db.transaction(() => {
      const product = db.prepare('SELECT id, stock FROM products WHERE id=?').get(productId);
      if (!product) {
        throw new HttpError(404, 'NOT_FOUND', 'Product not found');
      }

      const cart = getCartDetails(req.user.sub).cart;
      const existingItem = db
        .prepare('SELECT quantity FROM cart_items WHERE cart_id=? AND product_id=?')
        .get(cart.id, productId);

      const currentQty = existingItem ? existingItem.quantity : 0;
      const targetQty = currentQty + quantity;

      if (targetQty > 99) {
        throw new HttpError(400, 'VALIDATION_ERROR', 'Total quantity per item must be between 1 and 99');
      }

      if (targetQty > product.stock) {
        throw new HttpError(409, 'INSUFFICIENT_STOCK', 'Requested quantity exceeds available stock');
      }

      db.prepare(
        `INSERT INTO cart_items(cart_id, product_id, quantity) 
         VALUES(?,?,?) 
         ON CONFLICT(cart_id, product_id) DO UPDATE SET quantity = excluded.quantity`
      ).run(cart.id, productId, targetQty);
    });

    addTx();
  } catch (e) {
    return next(e);
  }

  const updated = getCartDetails(req.user.sub);
  res.status(201).json({
    items: updated.items,
    subtotal_cents: updated.subtotal_cents,
    discount_cents: updated.discount_cents,
    tax_cents: updated.tax_cents,
    shipping_cents: updated.shipping_cents,
    total_cents: updated.total_cents,
    coupon_code: updated.coupon_code,
  });
});

r.patch('/items/:productId', (req, res, next) => {
  const productId = Number(req.params.productId);
  if (!Number.isSafeInteger(productId) || productId <= 0) {
    return next(new HttpError(404, 'NOT_FOUND', 'Product not found'));
  }

  const parsedQty = z.number().int().min(1).max(99).safeParse(req.body?.quantity);
  if (!parsedQty.success) {
    return next(new HttpError(400, 'VALIDATION_ERROR', 'Quantity must be an integer between 1 and 99'));
  }

  const newQty = parsedQty.data;

  const product = db.prepare('SELECT stock FROM products WHERE id=?').get(productId);
  if (!product) {
    return next(new HttpError(404, 'NOT_FOUND', 'Product not found'));
  }

  if (newQty > product.stock) {
    return next(new HttpError(409, 'INSUFFICIENT_STOCK', 'Requested quantity exceeds available stock'));
  }

  const cart = getCartDetails(req.user.sub).cart;
  const result = db
    .prepare('UPDATE cart_items SET quantity=? WHERE cart_id=? AND product_id=?')
    .run(newQty, cart.id, productId);

  if (result.changes === 0) {
    return next(new HttpError(404, 'NOT_FOUND', 'Item not in cart'));
  }

  const updated = getCartDetails(req.user.sub);
  res.json({
    items: updated.items,
    subtotal_cents: updated.subtotal_cents,
    discount_cents: updated.discount_cents,
    tax_cents: updated.tax_cents,
    shipping_cents: updated.shipping_cents,
    total_cents: updated.total_cents,
    coupon_code: updated.coupon_code,
  });
});

r.delete('/items/:productId', (req, res, next) => {
  const productId = Number(req.params.productId);
  if (!Number.isSafeInteger(productId) || productId <= 0) {
    return next(new HttpError(404, 'NOT_FOUND', 'Product not found'));
  }

  const cart = getCartDetails(req.user.sub).cart;
  db.prepare('DELETE FROM cart_items WHERE cart_id=? AND product_id=?').run(cart.id, productId);

  const updated = getCartDetails(req.user.sub);
  res.json({
    items: updated.items,
    subtotal_cents: updated.subtotal_cents,
    discount_cents: updated.discount_cents,
    tax_cents: updated.tax_cents,
    shipping_cents: updated.shipping_cents,
    total_cents: updated.total_cents,
    coupon_code: updated.coupon_code,
  });
});

r.delete('/', (req, res) => {
  const cart = getCartDetails(req.user.sub).cart;
  const clearTx = db.transaction(() => {
    db.prepare('DELETE FROM cart_items WHERE cart_id=?').run(cart.id);
    db.prepare('UPDATE carts SET coupon_code=NULL WHERE id=?').run(cart.id);
  });
  clearTx();
  res.status(204).end();
});

r.post('/coupon', (req, res, next) => {
  const code = String(req.body?.code || '').trim().toUpperCase();
  if (!code) {
    return next(new HttpError(400, 'COUPON_INVALID', 'Coupon code is required'));
  }

  const coupon = findCoupon(code);
  const nowMs = Date.now();
  if (
    !coupon ||
    !coupon.active ||
    (coupon.expires_at && Date.parse(coupon.expires_at) <= nowMs) ||
    (coupon.max_uses != null && coupon.used_count >= coupon.max_uses)
  ) {
    return next(new HttpError(400, 'COUPON_INVALID', 'Coupon is invalid or expired'));
  }

  const currentCart = getCartDetails(req.user.sub);
  if (currentCart.subtotal_cents < (coupon.min_subtotal_cents || 0)) {
    return next(new HttpError(400, 'COUPON_MINIMUM', 'Cart does not meet minimum subtotal for this coupon'));
  }

  db.prepare('UPDATE carts SET coupon_code=? WHERE id=?').run(coupon.code, currentCart.cart.id);

  const updated = getCartDetails(req.user.sub);
  res.json({
    items: updated.items,
    subtotal_cents: updated.subtotal_cents,
    discount_cents: updated.discount_cents,
    tax_cents: updated.tax_cents,
    shipping_cents: updated.shipping_cents,
    total_cents: updated.total_cents,
    coupon_code: updated.coupon_code,
  });
});

r.delete('/coupon', (req, res) => {
  const cart = getCartDetails(req.user.sub).cart;
  db.prepare('UPDATE carts SET coupon_code=NULL WHERE id=?').run(cart.id);

  const updated = getCartDetails(req.user.sub);
  res.json({
    items: updated.items,
    subtotal_cents: updated.subtotal_cents,
    discount_cents: updated.discount_cents,
    tax_cents: updated.tax_cents,
    shipping_cents: updated.shipping_cents,
    total_cents: updated.total_cents,
    coupon_code: updated.coupon_code,
  });
});

export default r;
