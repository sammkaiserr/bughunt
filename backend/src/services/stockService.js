import { db } from '../db/connection.js';

export function reserveStock(productId, qty) {
  if (qty <= 0) return false;
  return (
    db.prepare('UPDATE products SET stock = stock - ? WHERE id = ? AND stock >= ?')
      .run(qty, productId, qty).changes === 1
  );
}

export function restoreStock(productId, qty) {
  if (qty <= 0) return;
  db.prepare('UPDATE products SET stock = stock + ? WHERE id = ?').run(qty, productId);
}
