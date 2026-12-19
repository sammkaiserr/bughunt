import { Router } from 'express';
import { db } from '../db/connection.js';
import { auth } from '../middleware/auth.js';
import { requireRole } from '../middleware/requireRole.js';
import { HttpError } from '../utils/httpError.js';
import { orderDto, cancelOrderTx } from './orders.js';

const r = Router();
r.use(auth, requireRole('admin'));

const now = () => new Date().toISOString();

const ALLOWED_TRANSITIONS = {
  pending: ['cancelled'],
  paid: ['shipped', 'cancelled'],
  shipped: ['delivered'],
  delivered: [],
  cancelled: [],
  refunded: [],
};

r.get('/orders', (req, res) => {
  const page = Math.max(1, Number(req.query.page) || 1);
  const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 100));
  const offset = (page - 1) * limit;

  const rows = db
    .prepare('SELECT * FROM orders ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?')
    .all(limit, offset);

  const ids = rows.map(o => o.id);
  const grouped = new Map(ids.map(id => [id, []]));

  if (ids.length) {
    const marks = ids.map(() => '?').join(',');
    const orderItems = db
      .prepare(
        `SELECT oi.*, p.name 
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
  const total = db.prepare('SELECT COUNT(*) AS n FROM orders').get().n;

  res.json({ items, page, limit, total });
});

r.patch('/orders/:id/status', (req, res, next) => {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id <= 0) {
    return next(new HttpError(404, 'NOT_FOUND', 'Order not found'));
  }

  const { status } = req.body || {};
  if (!status || typeof status !== 'string') {
    return next(new HttpError(400, 'VALIDATION_ERROR', 'Target status string is required'));
  }

  const tx = db.transaction(() => {
    const order = db.prepare('SELECT * FROM orders WHERE id=?').get(id);
    if (!order) {
      throw new HttpError(404, 'NOT_FOUND', 'Order not found');
    }

    const validTargets = ALLOWED_TRANSITIONS[order.status] || [];
    if (!validTargets.includes(status)) {
      throw new HttpError(
        409,
        'INVALID_TRANSITION',
        `Cannot transition order from '${order.status}' to '${status}'`
      );
    }

    if (status === 'cancelled') {
      return cancelOrderTx({ orderId: id, requireOwnership: false });
    }

    db.prepare('UPDATE orders SET status=?, updated_at=? WHERE id=?').run(status, now(), id);
    return orderDto(id);
  });

  try {
    const updated = tx();
    res.json({ order: updated });
  } catch (e) {
    next(e);
  }
});

r.post('/orders/:id/refund', (req, res, next) => {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id <= 0) {
    return next(new HttpError(404, 'NOT_FOUND', 'Order not found'));
  }

  const amount = Number(req.body?.amount_cents);
  if (!Number.isSafeInteger(amount) || amount <= 0) {
    return next(new HttpError(400, 'INVALID_AMOUNT', 'Refund amount must be a positive integer in cents'));
  }

  const tx = db.transaction(() => {
    const order = db.prepare('SELECT * FROM orders WHERE id=?').get(id);
    if (!order) {
      throw new HttpError(404, 'NOT_FOUND', 'Order not found');
    }

    if (!['paid', 'shipped', 'delivered'].includes(order.status)) {
      throw new HttpError(
        409,
        'INVALID_TRANSITION',
        `Order with status '${order.status}' cannot be refunded`
      );
    }

    const paidTotal = db
      .prepare("SELECT COALESCE(SUM(amount_cents), 0) AS total FROM payments WHERE order_id=? AND status='paid'")
      .get(id).total;

    const refunded = db
      .prepare('SELECT COALESCE(SUM(amount_cents), 0) AS total FROM refunds WHERE order_id=?')
      .get(id).total;

    if (refunded + amount > paidTotal) {
      throw new HttpError(
        400,
        'REFUND_EXCEEDS_PAID',
        'Refund amount exceeds remaining refundable balance'
      );
    }

    db.prepare('INSERT INTO refunds(order_id, amount_cents, created_at) VALUES(?,?,?)').run(
      id,
      amount,
      now()
    );

    if (refunded + amount === paidTotal) {
      db.prepare("UPDATE orders SET status='refunded', updated_at=? WHERE id=?").run(now(), id);
    }

    return {
      order: orderDto(id),
      refunded_cents: refunded + amount,
    };
  });

  try {
    const result = tx();
    res.json(result);
  } catch (e) {
    next(e);
  }
});

r.get('/reports/sales', (req, res) => {
  const result = db
    .prepare(
      `SELECT
         COUNT(*) AS orders,
         COALESCE(SUM(COALESCE(p.paid_cents, 0) - COALESCE(rf.refunded_cents, 0)), 0) AS revenue_cents
       FROM orders o
       LEFT JOIN (
         SELECT order_id, SUM(amount_cents) AS paid_cents
         FROM payments
         WHERE status = 'paid'
         GROUP BY order_id
       ) p ON p.order_id = o.id
       LEFT JOIN (
         SELECT order_id, SUM(amount_cents) AS refunded_cents
         FROM refunds
         GROUP BY order_id
       ) rf ON rf.order_id = o.id
       WHERE o.status IN ('paid', 'shipped', 'delivered', 'refunded')`
    )
    .get();

  res.json({
    orders: result.orders,
    revenue_cents: result.revenue_cents,
  });
});

export default r;
