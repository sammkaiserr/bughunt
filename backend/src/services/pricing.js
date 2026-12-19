import { percentOf, sumLines } from './money.js';

export function calculatePricing(lines, coupon = null) {
  const lineTotals = lines.map(x => x.unit_price_cents * x.quantity);
  const subtotal_cents = sumLines(lineTotals);

  if (lines.length === 0) {
    return {
      subtotal_cents: 0,
      discount_cents: 0,
      tax_cents: 0,
      shipping_cents: 0,
      total_cents: 0,
    };
  }

  let discount_cents = 0;
  const nowMs = Date.now();
  if (
    coupon &&
    coupon.active &&
    (!coupon.expires_at || Date.parse(coupon.expires_at) > nowMs) &&
    (coupon.max_uses == null || coupon.used_count < coupon.max_uses) &&
    subtotal_cents >= (coupon.min_subtotal_cents || 0)
  ) {
    discount_cents = percentOf(subtotal_cents, coupon.percent_off);
  }

  const taxable = subtotal_cents - discount_cents;
  const tax_cents = percentOf(taxable, 8);
  const shipping_cents = taxable >= 5000 ? 0 : 499;

  return {
    subtotal_cents,
    discount_cents,
    tax_cents,
    shipping_cents,
    total_cents: taxable + tax_cents + shipping_cents,
  };
}
