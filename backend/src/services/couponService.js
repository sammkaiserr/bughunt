import { db } from '../db/connection.js';

export function findCoupon(code) {
  if (!code) return null;
  return db
    .prepare('SELECT * FROM coupons WHERE code=? COLLATE NOCASE')
    .get(String(code).trim().toUpperCase());
}

export function redeemCoupon(code) {
  if (!code) return false;
  const result = db
    .prepare(
      'UPDATE coupons SET used_count=used_count+1 WHERE code=? COLLATE NOCASE AND active=1 AND (max_uses IS NULL OR used_count<max_uses) AND (expires_at IS NULL OR julianday(expires_at)>julianday(?))'
    )
    .run(String(code).trim().toUpperCase(), new Date().toISOString());
  return result.changes === 1;
}

export function releaseCoupon(code) {
  if (!code) return;
  db.prepare(
    'UPDATE coupons SET used_count=MAX(0,used_count-1) WHERE code=? COLLATE NOCASE'
  ).run(String(code).trim().toUpperCase());
}
