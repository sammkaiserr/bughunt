import { Router } from 'express';
import { db } from '../db/connection.js';
import { auth } from '../middleware/auth.js';
import { HttpError } from '../utils/httpError.js';
import { sumLines } from '../services/money.js';
import { calculatePricing } from '../services/pricing.js';
import { findCoupon, redeemCoupon, releaseCoupon } from '../services/couponService.js';
import { reserveStock, restoreStock } from '../services/stockService.js';
import { charge } from '../services/paymentClient.js';
import { sendEmail } from '../services/emailClient.js';

const r = Router();
r.use(auth);

const now = () => new Date().toISOString();

export const activePaymentOrderIds = new Set();
const inFlightCheckouts = new Map();

export function orderDto(id) {
  const order = db.prepare('SELECT * FROM orders WHERE id=?').get(id);
  if (!order) return null;

  const items = db
    .prepare(
      `SELECT oi.*, p.name, p.category, p.image_url 
       FROM order_items oi 
       JOIN products p ON p.id = oi.product_id 
       WHERE oi.order_id = ? 
       ORDER BY oi.id ASC`
    )
    .all(id);

  return { ...order, items };
}

function commitSettledOrder(orderId, paymentReference, totalCents, cartId) {
  const commitTx = db.transaction(() => {
    const t = now();
    const updated = db
      .prepare("UPDATE orders SET status='paid', payment_ref=?, updated_at=? WHERE id=? AND status='pending'")
      .run(paymentReference, t, orderId);

    if (updated.changes !== 1) {
      throw new HttpError(409, 'INVALID_TRANSITION', 'Order is no longer pending and cannot be settled');
    }

    const upgraded = db
      .prepare(
        "UPDATE payments SET status='paid', provider_ref=? WHERE order_id=? AND status='settlement_pending'"
      )
      .run(paymentReference, orderId);

    if (upgraded.changes === 0) {
      const existingPaid = db
        .prepare("SELECT id FROM payments WHERE order_id=? AND status='paid'")
        .get(orderId);
      if (!existingPaid) {
        db.prepare(
          "INSERT INTO payments(order_id, amount_cents, status, provider_ref, created_at) VALUES(?,?,'paid',?,?)"
        ).run(orderId, totalCents, paymentReference, t);
      }
    }

    if (cartId) {
      const orderedItems = db
        .prepare('SELECT product_id, quantity FROM order_items WHERE order_id=?')
        .all(orderId);

      for (const item of orderedItems) {
        const cartRow = db
          .prepare('SELECT quantity FROM cart_items WHERE cart_id=? AND product_id=?')
          .get(cartId, item.product_id);
        if (!cartRow) continue;
        if (cartRow.quantity <= item.quantity) {
          db.prepare('DELETE FROM cart_items WHERE cart_id=? AND product_id=?').run(
            cartId,
            item.product_id
          );
        } else {
          db.prepare('UPDATE cart_items SET quantity = quantity - ? WHERE cart_id=? AND product_id=?').run(
            item.quantity,
            cartId,
            item.product_id
          );
        }
      }

      db.prepare('UPDATE carts SET coupon_code=NULL WHERE id=?').run(cartId);
    }
  });

  commitTx();
}

export function cancelOrderTx({ orderId, userId = null, requireOwnership = false }) {
  const tx = db.transaction(() => {
    const order = db.prepare('SELECT * FROM orders WHERE id=?').get(orderId);

    if (!order || (requireOwnership && order.user_id !== userId)) {
      throw new HttpError(404, 'NOT_FOUND', 'Order not found');
    }

    if (activePaymentOrderIds.has(orderId)) {
      throw new HttpError(
        409,
        'PAYMENT_IN_PROGRESS',
        'Order cannot be cancelled while payment is in progress'
      );
    }

    if (order.status === 'pending' && order.payment_ref) {
      throw new HttpError(
        409,
        'INVALID_TRANSITION',
        'Order has a payment pending settlement and cannot be cancelled'
      );
    }

    if (!['pending', 'paid'].includes(order.status)) {
      throw new HttpError(409, 'INVALID_TRANSITION', `Cannot cancel an order in '${order.status}' status`);
    }

    const updated = db
      .prepare("UPDATE orders SET status='cancelled', updated_at=? WHERE id=? AND status IN ('pending','paid')")
      .run(now(), orderId);

    if (updated.changes !== 1) {
      throw new HttpError(409, 'INVALID_TRANSITION', 'Order status changed concurrently');
    }

    if (order.status === 'paid') {
      const paidTotal = db
        .prepare("SELECT COALESCE(SUM(amount_cents), 0) AS total FROM payments WHERE order_id=? AND status='paid'")
        .get(orderId).total;
      const alreadyRefunded = db
        .prepare('SELECT COALESCE(SUM(amount_cents), 0) AS total FROM refunds WHERE order_id=?')
        .get(orderId).total;
      const remainingRefundable = paidTotal - alreadyRefunded;
      if (remainingRefundable > 0) {
        db.prepare('INSERT INTO refunds(order_id, amount_cents, created_at) VALUES(?,?,?)').run(
          orderId,
          remainingRefundable,
          now()
        );
      }
    }

    const items = db
      .prepare('SELECT product_id, quantity FROM order_items WHERE order_id=?')
      .all(orderId);

    for (const item of items) {
      restoreStock(item.product_id, item.quantity);
    }

    if (order.status === 'pending' && order.coupon_code) {
      releaseCoupon(order.coupon_code);
    }

    return orderDto(orderId);
  });

  return tx();
}

async function runCheckout(userId, key, stubMode) {
  const existingCart = db.prepare('SELECT id FROM carts WHERE user_id=?').get(userId);
  const prior = db
    .prepare('SELECT * FROM orders WHERE user_id=? AND idempotency_key=?')
    .get(userId, key);

  if (prior && prior.status !== 'pending') {
    return { status: 200, order: orderDto(prior.id) };
  }

  if (prior && prior.status === 'pending' && prior.payment_ref) {
    try {
      commitSettledOrder(prior.id, prior.payment_ref, prior.total_cents, existingCart?.id);
    } catch {
      throw new HttpError(
        503,
        'SERVICE_UNAVAILABLE',
        'Order commit failed after payment authorization, please retry'
      );
    }
    return { status: 200, order: orderDto(prior.id) };
  }

  let orderId;
  let cartId;
  let items = [];
  let pricing;
  let coupon = null;
  let couponRedeemed = false;

  if (prior && prior.status === 'pending' && !prior.payment_ref) {
    orderId = prior.id;
    cartId = existingCart?.id;
    items = db
      .prepare('SELECT product_id, quantity, unit_price_cents AS price_cents FROM order_items WHERE order_id=?')
      .all(orderId);
    pricing = { total_cents: prior.total_cents };
    if (prior.coupon_code) {
      coupon = findCoupon(prior.coupon_code);
      couponRedeemed = Boolean(coupon);
    }
  } else {
    const reserveTx = db.transaction(() => {
      const cart = db.prepare('SELECT * FROM carts WHERE user_id=?').get(userId);
      if (!cart) {
        throw new HttpError(400, 'CART_EMPTY', 'Cart is empty');
      }
      cartId = cart.id;

      items = db
        .prepare(
          `SELECT ci.product_id, ci.quantity, p.name, p.price_cents, p.stock 
           FROM cart_items ci 
           JOIN products p ON p.id = ci.product_id 
           WHERE ci.cart_id = ?`
        )
        .all(cart.id);

      if (!items.length) {
        throw new HttpError(400, 'CART_EMPTY', 'Cart is empty');
      }

      for (const item of items) {
        if (item.quantity < 1 || item.quantity > 99) {
          throw new HttpError(400, 'INVALID_QUANTITY', 'Item quantity must be between 1 and 99');
        }
        if (item.quantity > item.stock) {
          throw new HttpError(409, 'INSUFFICIENT_STOCK', `Insufficient stock for product ${item.name}`);
        }
      }

      const rawCoupon = cart.coupon_code ? findCoupon(cart.coupon_code) : null;
      const subtotalCents = sumLines(items.map(x => x.price_cents * x.quantity));
      coupon =
        rawCoupon && subtotalCents >= (rawCoupon.min_subtotal_cents || 0) ? rawCoupon : null;
      pricing = calculatePricing(
        items.map(x => ({ unit_price_cents: x.price_cents, quantity: x.quantity })),
        coupon
      );

      for (const item of items) {
        if (!reserveStock(item.product_id, item.quantity)) {
          throw new HttpError(409, 'INSUFFICIENT_STOCK', `Stock unavailable for product ${item.name}`);
        }
      }

      if (coupon) {
        if (!redeemCoupon(coupon.code)) {
          throw new HttpError(409, 'COUPON_UNAVAILABLE', 'Coupon is no longer available or has expired');
        }
        couponRedeemed = true;
      }

      const t = now();
      const insertInfo = db
        .prepare(
          `INSERT INTO orders(user_id, status, subtotal_cents, discount_cents, tax_cents, shipping_cents, total_cents, coupon_code, idempotency_key, created_at, updated_at) 
           VALUES(?, 'pending', ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          userId,
          pricing.subtotal_cents,
          pricing.discount_cents,
          pricing.tax_cents,
          pricing.shipping_cents,
          pricing.total_cents,
          coupon ? coupon.code : null,
          key,
          t,
          t
        );

      orderId = Number(insertInfo.lastInsertRowid);

      const itemInsert = db.prepare(
        'INSERT INTO order_items(order_id, product_id, quantity, unit_price_cents) VALUES(?,?,?,?)'
      );
      for (const item of items) {
        itemInsert.run(orderId, item.product_id, item.quantity, item.price_cents);
      }
    });

    reserveTx();
  }

  let payment;
  activePaymentOrderIds.add(orderId);
  try {
    payment = await charge(pricing.total_cents, key, stubMode);
  } catch (paymentErr) {
    const compensateTx = db.transaction(() => {
      db.prepare('DELETE FROM order_items WHERE order_id=?').run(orderId);
      db.prepare('DELETE FROM orders WHERE id=?').run(orderId);

      for (const item of items) {
        restoreStock(item.product_id, item.quantity);
      }

      if (couponRedeemed && coupon?.code) {
        releaseCoupon(coupon.code);
      }
    });

    compensateTx();

    const status = paymentErr.status || 502;
    const code =
      status === 402
        ? 'PAYMENT_DECLINED'
        : status === 504
          ? 'PAYMENT_TIMEOUT'
          : 'PAYMENT_FAILED';

    throw new HttpError(status, code, paymentErr.message || 'Payment processing failed');
  } finally {
    activePaymentOrderIds.delete(orderId);
  }

  try {
    commitSettledOrder(orderId, payment.reference, pricing.total_cents, cartId);
  } catch {
    try {
      const t = now();
      db.prepare("UPDATE orders SET payment_ref=?, updated_at=? WHERE id=? AND status='pending'").run(
        payment.reference,
        t,
        orderId
      );
      const existingPayment = db
        .prepare("SELECT id FROM payments WHERE order_id=? AND status IN ('paid','settlement_pending')")
        .get(orderId);
      if (!existingPayment) {
        db.prepare(
          "INSERT INTO payments(order_id, amount_cents, status, provider_ref, created_at) VALUES(?,?,'settlement_pending',?,?)"
        ).run(orderId, pricing.total_cents, payment.reference, t);
      }
    } catch {}
    throw new HttpError(
      503,
      'SERVICE_UNAVAILABLE',
      'Order commit failed after payment authorization, please retry'
    );
  }

  const user = db.prepare('SELECT email FROM users WHERE id=?').get(userId);
  if (user?.email) {
    void sendEmail(
      user.email,
      'TaskShop Order Confirmation',
      `Your order #${orderId} for a total of $${(pricing.total_cents / 100).toFixed(2)} has been confirmed.`
    );
  }

  return { status: 201, order: orderDto(orderId) };
}

r.post('/', async (req, res, next) => {
  const key = String(req.get('Idempotency-Key') || '').trim();
  if (!key || key.length > 128) {
    return next(new HttpError(400, 'IDEMPOTENCY_KEY_REQUIRED', 'Idempotency-Key header is required'));
  }

  const userId = Number(req.user.sub);
  const mapKey = `${userId}:${key}`;
  const existingFlight = inFlightCheckouts.get(mapKey);

  if (existingFlight) {
    try {
      const settled = await existingFlight;
      return res.status(200).json({ order: orderDto(settled.order.id) });
    } catch (e) {
      return next(e);
    }
  }

  const promise = runCheckout(userId, key, req.get('X-Stub-Mode'));
  inFlightCheckouts.set(mapKey, promise);

  try {
    const result = await promise;
    return res.status(result.status).json({ order: result.order });
  } catch (e) {
    return next(e);
  } finally {
    inFlightCheckouts.delete(mapKey);
  }
});

r.get('/', (req, res) => {
  const page = Math.max(1, Number(req.query.page) || 1);
  const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 20));
  const offset = (page - 1) * limit;
  const userId = Number(req.user.sub);

  const rows = db
    .prepare('SELECT * FROM orders WHERE user_id=? ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?')
    .all(userId, limit, offset);

  const ids = rows.map(o => o.id);
  const grouped = new Map(ids.map(id => [id, []]));

  if (ids.length) {
    const marks = ids.map(() => '?').join(',');
    const orderItems = db
      .prepare(
        `SELECT oi.*, p.name, p.category, p.image_url 
         FROM order_items oi 
         JOIN products p ON p.id = oi.product_id 
         WHERE oi.order_id IN (${marks})`
      )
      .all(...ids);

    for (const item of orderItems) {
      grouped.get(item.order_id)?.push(item);
    }
  }

  const items = rows.map(o => ({ ...o, items: grouped.get(o.id) || [] }));
  const total = db.prepare('SELECT COUNT(*) AS n FROM orders WHERE user_id=?').get(userId).n;

  res.json({ items, page, limit, total });
});

r.get('/:id', (req, res, next) => {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id <= 0) {
    return next(new HttpError(404, 'NOT_FOUND', 'Order not found'));
  }

  const o = orderDto(id);
  if (!o || (o.user_id !== Number(req.user.sub) && req.user.role !== 'admin')) {
    return next(new HttpError(404, 'NOT_FOUND', 'Order not found'));
  }

  res.json({ order: o });
});

r.post('/:id/cancel', (req, res, next) => {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id <= 0) {
    return next(new HttpError(404, 'NOT_FOUND', 'Order not found'));
  }

  try {
    const order = cancelOrderTx({
      orderId: id,
      userId: Number(req.user.sub),
      requireOwnership: true,
    });
    res.json({ order });
  } catch (e) {
    next(e);
  }
});

export default r;
