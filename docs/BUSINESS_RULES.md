# TaskShop Business Rules & Domain Invariants

This document specifies the exact business rules, domain calculations, constraints, and state transitions implemented in TaskShop.

---

## 1. Monetary Calculations & Rounding Rules

1. **Integer Cents Representation**:
   - All prices, subtotals, discounts, taxes, shipping, payment amounts, and refunds are strictly represented as safe integer cents. No floating-point amounts are ever persisted or used in arithmetic calculations.
2. **Centralized Half-Up Rounding**:
   - `services/money.js` is the single source of truth for rounding in the application.
   - `roundHalfUp(numerator, denominator)` uses integer math: `Math.floor((numerator + Math.floor(denominator / 2)) / denominator)`.
   - `percentOf(amount, percent)` calls `roundHalfUp(amount * percent, 100)`.
   - Cart totals and order invoice totals must use the identical pricing calculation function (`calculatePricing`).
3. **Line Calculations and Summing**:
   - Each item line total is computed as `unit_price_cents * quantity`.
   - The order `subtotal_cents` is the exact sum of all line totals (`sumLines`).

---

## 2. Order Total, Tax, Shipping & Coupons

1. **Order Total Formula**:
   $$\text{Total} = \text{Subtotal} - \text{Discount} + \text{Tax} + \text{Shipping}$$
2. **Promotional Coupon Rules**:
   - A coupon is eligible if and only if:
     - `active == 1`
     - `expires_at` is null or in the future (`expires_at > now`)
     - `used_count < max_uses` (or `max_uses` is null)
     - `subtotal_cents >= min_subtotal_cents`
   - The coupon percentage applies **once** to the subtotal: `discount_cents = percentOf(subtotal_cents, coupon.percent_off)`.
   - If subtotal is below minimum (`subtotal_cents < min_subtotal_cents`), or coupon is expired/inactive/exhausted, discount is 0.
   - At checkout (`POST /api/orders`), if cart subtotal has dropped below `min_subtotal_cents`, checkout still proceeds (`201`) with `discount_cents = 0`, `orders.coupon_code = null`, and **does not** increment `coupons.used_count`. Eligible coupons (`subtotal_cents >= min_subtotal_cents`) **are** redeemed at checkout even if `percentOf` rounds `discount_cents` to `0`.
3. **Sales Tax (8%)**:
   - Tax is applied **after** the discount is subtracted from the subtotal.
   - $\text{Taxable} = \text{subtotal\_cents} - \text{discount\_cents}$.
   - $\text{tax\_cents} = \text{percentOf}(\text{Taxable}, 8)$.
4. **Shipping Threshold (Free at 5,000 cents)**:
   - Shipping is **free** (\$0.00) if post-discount subtotal $(\text{subtotal\_cents} - \text{discount\_cents}) \ge 5000$ cents inclusive.
   - Otherwise, shipping is 499 cents (\$4.99).
   - If cart is completely empty, shipping is 0 and total is 0.
5. **Database Authority on Prices**:
   - Prices always originate from the database. Any client-sent prices, totals, or line amounts are strictly ignored.

---

## 3. Inventory & Cart Constraints

1. **Quantity Constraints**:
   - Item quantities in carts and orders must be positive integers between 1 and 99 (`1 <= quantity <= 99`).
   - Requested quantity cannot exceed available product stock.
2. **Atomic Stock Decrement**:
   - Stock is reserved inside a database transaction:
     `UPDATE products SET stock = stock - ? WHERE id = ? AND stock >= ?`
   - If any item cannot be decremented, the entire reservation transaction aborts and returns `409 Conflict` (`INSUFFICIENT_STOCK`).
3. **Atomic Coupon Consumption**:
   - Coupon usage count is incremented atomically:
     `UPDATE coupons SET used_count = used_count + 1 WHERE code=? COLLATE NOCASE AND active=1 AND (max_uses IS NULL OR used_count < max_uses) AND (expires_at IS NULL OR julianday(expires_at) > julianday(?))`
   - If the update affects 0 rows, checkout aborts with `409 Conflict` (`COUPON_UNAVAILABLE`).

---

## 4. Order Checkout Lifecycle & SQLite Transaction Boundaries

1. **Two-Phase Commit with Compensation Pattern**:
   - SQLite connections using `better-sqlite3` must never hold transactions open across an asynchronous `await` (such as network calls to payment providers).
   - **Phase 1 (Sync Reservation)**:
     - In a synchronous SQLite transaction: reserve stock for all items, atomically redeem coupon, insert order with status `'pending'`, insert order line items.
   - **Phase 2 (Payment Call)**:
     - Call payment gateway `charge()` outside any SQLite transaction with an `AbortController` timeout (`PAYMENT_TIMEOUT_MS`).
   - **Phase 3A (Commit on Payment Success)**:
     - In a second synchronous SQLite transaction: verify `orders.status = 'pending'` (`.changes === 1`), update order status to `'paid'` and persist `payment_ref`, record `'paid'` row in `payments` (or upgrade `'settlement_pending'`), deduct **only** the checked-out `order_items` quantities from `cart_items` (preserving any items added while payment was in flight), and clear `carts.coupon_code = NULL`.
     - Dispatch non-blocking confirmation email asynchronously.
   - **Post-Charge DB Commit Recovery Boundary**:
     - If `charge()` succeeded and returned a `payment.reference`, **never** run compensation (`compensateTx`). Persist `orders.payment_ref` on the `'pending'` order (plus best-effort `'settlement_pending'` payment row) and return `503`. Subsequent retries with the same `Idempotency-Key` detect `prior.payment_ref` and complete `commitTx` without calling `charge()` again.
     - *Scope boundary*: This guarantees recovery for post-charge, post-reference DB commit failures. Because the local payment stub does not deduplicate by `Idempotency-Key` and exposes no transaction lookup API, a crash or timeout *before* receiving/persisting `payment_ref` cannot guarantee zero duplicate charge without provider-side idempotency or external reconciliation.
   - **Phase 3B (Compensation on Payment Failure/Timeout/Decline)**:
     - Runs **only** when `charge()` throws before returning a reference.
     - In a synchronous SQLite transaction: delete order line items, delete the pending order row (ensuring **no order row** remains in the database), restore reserved stock (`UPDATE products SET stock = stock + ? WHERE id = ?`), release redeemed coupon (`UPDATE coupons SET used_count = MAX(0, used_count - 1) WHERE code = ?`).
     - Map error code to appropriate HTTP status: `402` (decline), `504` (gateway timeout), or `502` (gateway connection/response error).

2. **Idempotency & Concurrency**:
   - Checkout requires the `Idempotency-Key` header (1–128 characters), scoped strictly to the authenticated `user_id`.
   - Concurrent in-process requests sharing `(user_id, idempotency_key)` coalesce onto the active checkout promise and return the settled outcome (`200` paid order or matching error, never `200 'pending'`).
   - If an order with that key is already settled (`paid`, etc.), checkout returns `200 OK` immediately without charging again.

---

## 5. Order State Machine & Transitions

1. **State Graph**:
   ```mermaid
   stateDiagram-v2
     [*] --> pending
     pending --> paid: Payment succeeded
     pending --> cancelled: User/System cancel (restocks)
     paid --> shipped: Admin dispatch
     paid --> cancelled: User/Admin cancel (restocks)
     paid --> refunded: Admin refund
     shipped --> delivered: Carrier delivery
     shipped --> refunded: Admin return/refund
     delivered --> refunded: Admin return/refund
     cancelled --> [*]
     refunded --> [*]
   ```
2. **Transition Rules**:
   - `pending` $\rightarrow$ `paid`, `cancelled`
   - `paid` $\rightarrow$ `shipped`, `cancelled`, `refunded`
   - `shipped` $\rightarrow$ `delivered`, `refunded`
   - `delivered` $\rightarrow$ `refunded`
   - Any transition outside this whitelist results in `409 Conflict` (`INVALID_TRANSITION`).
3. **Cancellation Restock & Simulated Refund Ledger**:
   - Cancelling an order in `pending` or `paid` state (by customer owner or admin) executes inside a single atomic SQLite transaction and cannot occur while payment is actively in flight or pending settlement (`409`).
   - For `'paid'` orders, cancellation performs a **simulated local refund ledger operation** (the payment stub has no `/refund` endpoint, so no external gateway call or real fund transfer occurs): it computes `remaining_refundable = paid_cents - already_refunded_cents` (must never be negative or exceed remaining balance) and, if `remaining_refundable > 0`, inserts that exact amount into `refunds` **before** restoring stock inside the same transaction.
   - Any failure in status update, refund ledger insertion, or stock restoration rolls back all three atomically.

---

## 6. Refunds & Sales Reporting (Admin Only)

1. **Eligibility & Manual Transitions**:
   - Only orders with status `paid`, `shipped`, or `delivered` are eligible for `POST /api/admin/orders/:id/refund`.
   - Manual `PATCH /api/admin/orders/:id/status` handles fulfillment transitions (`pending -> cancelled`, `paid -> shipped | cancelled`, `shipped -> delivered`) and rejects direct transitions to `'paid'` or `'refunded'` with `409`.
2. **Amount Restrictions**:
   - Refund amount must be a positive integer in cents.
   - Cumulative refunds cannot exceed the total amount paid (`status = 'paid'` payments):
     $$\text{amount\_cents} \le (\text{total\_paid} - \text{already\_refunded})$$
3. **Full Refund State Transition**:
   - When cumulative refunds equal the total paid amount, the order status transitions to `'refunded'`.
4. **Sales Report Consistency**:
   - `GET /api/admin/reports/sales` counts orders in `('paid', 'shipped', 'delivered', 'refunded')` (excluding `'pending'` and `'cancelled'`) and computes net collected revenue as $\sum (\text{paid payments} - \text{refunds})$ per qualifying order without Cartesian double-counting.

---

## 7. Product Catalog, Caching & Search

1. **Safe Search Queries**:
   - `GET /api/products?q=` trims input and escapes SQL `LIKE` wildcards (`%` and `_`) using `ESCAPE '\'`.
   - Parameterized queries prevent any SQL injection.
2. **Category Caching**:
   - Distinct categories are cached in memory for 30 seconds (callers receive a defensive copy).
   - Any successful administrative product write (create, update, delete, or image upload) immediately invalidates the category cache post-commit (failed `404`/`409` mutations do not flush the cache).
   - Deleting a product returns `409 PRODUCT_IN_USE` strictly when referenced in `order_items`; unordered products atomically remove non-order references (`cart_items`, `reviews`) and succeed (`204`).
3. **Pagination & Compact DTO**:
   - Product list queries cap limit at 100 (`1 <= limit <= 100`, default 20).
   - Product list returns compact DTO (`id, name, price_cents, stock, category, thumbnail`) omitting heavy text descriptions.

---

## 8. Reviews & Uploads

1. **Reviews**:
   - Authenticated users only.
   - Rating integer 1 to 5.
   - Review body max 1,000 characters; stripped of HTML tags and control characters on input, and must remain non-empty (`>= 1` char) **after** sanitization.
   - One review per user per product (`UNIQUE(product_id, user_id)`).
2. **Uploads**:
   - Admin only.
   - Restricted to `image/png`, `image/jpeg`, and `image/webp`.
   - File size capped at 2 MB.
   - Stored with cryptographically random hex filenames (`crypto.randomBytes(16) + ext`) to prevent path traversal.
