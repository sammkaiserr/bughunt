# TaskShop API Specification & Contract

All errors return JSON with the structure:
```json
{
  "error": {
    "code": "ERROR_CODE_STRING",
    "message": "Human readable description",
    "requestId": "uuid-v4",
    "details": {} // optional validation error field map
  }
}
```

Authentication uses `Authorization: Bearer <access_token>` in HTTP headers. Refresh tokens are stored in an `httpOnly`, `SameSite=Lax` cookie named `refreshToken`.

---

## 1. Authentication (`/api/auth`)

### `POST /api/auth/register`
- **Description**: Registers a new customer account. Ignores any client-sent `role`. Automatically provisions an empty cart.
- **Request Body**:
  ```json
  {
    "email": "user@example.com",
    "password": "Password123!",
    "name": "Jane Doe"
  }
  ```
- **Responses**:
  - `201 Created`:
    ```json
    {
      "user": { "id": 4, "email": "user@example.com", "name": "Jane Doe", "role": "user" },
      "accessToken": "eyJhbGciOi..."
    }
    ```
    Sets cookie: `refreshToken=...; HttpOnly; SameSite=Lax; Path=/api/auth`
  - `400 Bad Request`: Validation failure (short password, invalid email).
  - `409 Conflict`: `{"error": {"code": "EMAIL_EXISTS", "message": "Email already registered"}}`

### `POST /api/auth/login`
- **Description**: Authenticates user credentials. Rate-limited to 5 attempts/minute per IP + trimmed lowercase email. Non-string email payloads return `400 VALIDATION_ERROR`.
- **Request Body**:
  ```json
  { "email": "user1@shop.test", "password": "Password123!" }
  ```
- **Responses**:
  - `200 OK`:
    ```json
    {
      "user": { "id": 2, "email": "user1@shop.test", "name": "User One", "role": "user" },
      "accessToken": "eyJhbGciOi..."
    }
    ```
  - `401 Unauthorized`: Identical code and message for wrong password or nonexistent email:
    `{"error": {"code": "INVALID_CREDENTIALS", "message": "Invalid email or password"}}`
  - `429 Too Many Requests`: Rate limit reached; returns header `Retry-After: 60`.

### `POST /api/auth/refresh`
- **Description**: Atomically rotates the refresh token and issues a new access token. Replaying an already-revoked refresh token immediately revokes all active refresh tokens for that user and returns `401 Unauthorized`.
- **Cookie**: `refreshToken=<token>`
- **Responses**:
  - `200 OK`: `{"user": {...}, "accessToken": "..."}`
  - `401 Unauthorized`: Missing, expired, or revoked refresh token.

### `POST /api/auth/logout`
- **Description**: Revokes the refresh token server-side and clears the cookie.
- **Responses**: `204 No Content`.

### `GET /api/auth/me`
- **Headers**: `Authorization: Bearer <token>`
- **Responses**:
  - `200 OK`: `{"user": {"id": 1, "email": "admin@shop.test", "name": "TaskShop Admin", "role": "admin"}}`
  - `401 Unauthorized`: Missing or invalid token.

### `POST /api/auth/forgot`
- **Request Body**: `{"email": "user1@shop.test"}`
- **Responses**:
  - `200 OK`: `{"message": "If the account exists, reset instructions have been sent."}` (Prevents email enumeration).

### `POST /api/auth/reset`
- **Request Body**: `{"token": "<32_byte_hex_token>", "password": "NewPassword123!"}`
- **Responses**:
  - `200 OK`: `{"message": "Password reset successful"}` (Atomically consumes the token and revokes all active refresh tokens for the user).
  - `400 Bad Request`: Token expired, invalid, or already used (single-use enforced atomically, including under concurrent requests).

---

## 2. Products (`/api/products`)

### `GET /api/products`
- **Query Params**:
  - `q` (string, optional): search term (escapes `%` and `_`)
  - `category` (string, optional)
  - `minPrice`, `maxPrice` (integer cents, optional)
  - `sort`: `price_asc` | `price_desc` | `name` | `newest` (default `newest`)
  - `page`: integer $\ge 1$ (default 1)
  - `limit`: integer $1 \dots 100$ (default 20, capped at 100)
- **Response `200 OK`**:
  ```json
  {
    "items": [
      {
        "id": 1,
        "name": "Electronics Product 1",
        "price_cents": 1999,
        "stock": 0,
        "category": "Electronics",
        "thumbnail": null
      }
    ],
    "page": 1,
    "limit": 20,
    "total": 60
  }
  ```

### `GET /api/products/:id`
- **Response**:
  - `200 OK`: `{"product": {"id": 1, "name": "...", "description": "...", "price_cents": 1999, "stock": 0, "category": "Electronics", "image_url": null, "created_at": "..."}}`
  - `404 Not Found`: `{"error": {"code": "NOT_FOUND", "message": "Product not found"}}`

### `GET /api/categories`
- **Description**: Returns all distinct category names (cached for 30s).
- **Response `200 OK`**: `{"items": ["Beauty", "Books", "Electronics", "Fashion", "Home", "Sports"]}`

### `POST /api/products` (Admin Only)
- **Headers**: `Authorization: Bearer <admin_token>`
- **Request Body**:
  ```json
  {
    "name": "Mechanical Keyboard",
    "description": "RGB backlight with clicky switches",
    "price_cents": 8999,
    "stock": 35,
    "category": "Electronics"
  }
  ```
- **Responses**: `201 Created` with created product; `403 Forbidden` if not admin.

### `PUT /api/products/:id` (Admin Only)
- **Responses**: `200 OK` with updated product; `404 Not Found` if missing.

### `DELETE /api/products/:id` (Admin Only)
- **Responses**: `204 No Content` (atomically removes any non-order references such as cart items or reviews and invalidates category cache); `409 Conflict` (`PRODUCT_IN_USE`) strictly if the product is referenced in existing `order_items`.

### `POST /api/products/:id/image` (Admin Only)
- **Content-Type**: `multipart/form-data` with field `image`
- **Restrictions**: PNG, JPEG, WEBP; max 2 MB
- **Responses**: `201 Created` with `{"image_url": "/uploads/<random_hex>.png"}`.

---

## 3. Cart & Coupons (`/api/cart`)

### `GET /api/cart`
- **Headers**: `Authorization: Bearer <token>`
- **Response `200 OK`**:
  ```json
  {
    "items": [
      {
        "product_id": 3,
        "quantity": 2,
        "name": "Books Product 3",
        "price_cents": 20,
        "stock": 13,
        "category": "Books",
        "image_url": null
      }
    ],
    "subtotal_cents": 40,
    "discount_cents": 0,
    "tax_cents": 3,
    "shipping_cents": 499,
    "total_cents": 542,
    "coupon_code": null
  }
  ```

### `POST /api/cart/items`
- **Request Body**: `{"productId": 3, "quantity": 1}`
- **Responses**:
  - `201 Created`: Returns updated cart object with pricing preview.
  - `400 Bad Request`: Quantity $< 1$ or $> 99$.
  - `409 Conflict`: `{"error": {"code": "INSUFFICIENT_STOCK", "message": "Requested quantity exceeds available stock"}}`

### `PATCH /api/cart/items/:productId`
- **Request Body**: `{"quantity": 4}`
- **Responses**: `200 OK` with updated cart.

### `DELETE /api/cart/items/:productId`
- **Responses**: `200 OK` with updated cart.

### `DELETE /api/cart`
- **Description**: Clears all items and applied coupon from the cart.
- **Responses**: `204 No Content`.

### `POST /api/cart/coupon`
- **Request Body**: `{"code": "SAVE10"}`
- **Responses**:
  - `200 OK`: Returns updated cart with recalculation.
  - `400 Bad Request`: `COUPON_INVALID` or `COUPON_MINIMUM`.

### `DELETE /api/cart/coupon`
- **Responses**: `200 OK` with updated cart (coupon removed).

---

## 4. Orders & Checkout (`/api/orders`)

### `POST /api/orders`
- **Headers**:
  - `Authorization: Bearer <token>`
  - `Idempotency-Key: <unique_key>` (Required, max 128 chars)
- **Request Body**: `{}` (pricing and items derived from authenticated user's cart)
- **Responses**:
  - `201 Created`:
    ```json
    {
      "order": {
        "id": 12,
        "user_id": 2,
        "status": "paid",
        "subtotal_cents": 5000,
        "discount_cents": 500,
        "tax_cents": 360,
        "shipping_cents": 0,
        "total_cents": 4860,
        "coupon_code": "SAVE10",
        "idempotency_key": "unique-uuid",
        "payment_ref": "stub_pay_...",
        "created_at": "2026-11-22T14:00:00.000Z",
        "updated_at": "2026-11-22T14:00:00.000Z",
        "items": [...]
      }
    }
    ```
  - `200 OK`: Idempotent duplicate call with same key returns original order without re-charging.
  - `400 Bad Request`: `IDEMPOTENCY_KEY_REQUIRED` or `CART_EMPTY`.
  - `402 Payment Required`: `PAYMENT_DECLINED` (stock and coupon restored).
  - `409 Conflict`: `INSUFFICIENT_STOCK` or `COUPON_UNAVAILABLE`.
  - `502 Bad Gateway`: `PAYMENT_FAILED` (provider down, invalid response).
  - `503 Service Unavailable`: `SERVICE_UNAVAILABLE` (post-charge database commit failure after payment authorization; `orders.payment_ref` is preserved so idempotent retry completes settlement without charging again).
  - `504 Gateway Timeout`: `PAYMENT_TIMEOUT` (provider exceeded `PAYMENT_TIMEOUT_MS`).

### `GET /api/orders`
- **Description**: Paginated order history for the authenticated user (newest first).
- **Query Params**: `page` (default 1), `limit` (default 20, max 100).
- **Responses**: `200 OK` with `{items: [...], page, limit, total}`. Uses batched query (<= 3 queries).

### `GET /api/orders/:id`
- **Responses**:
  - `200 OK`: `{ "order": {...} }`
  - `404 Not Found`: Order doesn't exist, OR belongs to another user (IDOR protection; admin can view all).

### `POST /api/orders/:id/cancel`
- **Description**: Cancels own order if status is `'pending'` (and no payment is actively in progress or settled) or `'paid'`. Restocks products atomically. For `'paid'` orders, records a simulated refund ledger entry in `refunds` for the full remaining refundable balance (`paid - already_refunded`) inside the same transaction before restocking (no external payment-provider refund call is issued).
- **Responses**:
  - `200 OK`: Returns updated order with status `'cancelled'`.
  - `404 Not Found`: Order doesn't exist or belongs to another user.
  - `409 Conflict`: Order is already shipped, delivered, refunded, cancelled, or has a payment in progress / pending settlement.

---

## 5. Admin Order Fulfillment & Refunds (`/api/admin`)

### `GET /api/admin/orders`
- **Description**: Lists recent orders across all customers.
- **Responses**: `200 OK` with `{items: [...], page, limit, total}`.

### `PATCH /api/admin/orders/:id/status`
- **Description**: Transitions order fulfillment status (`pending -> cancelled`, `paid -> shipped | cancelled`, `shipped -> delivered`). Cancelling a `'paid'` order executes the same atomic simulated refund ledger + restock transaction as customer cancellation. Direct transitions to `'paid'` or `'refunded'` via this endpoint are rejected (`409`); use checkout settlement and `POST /api/admin/orders/:id/refund` respectively.
- **Request Body**: `{"status": "shipped"}`
- **Responses**:
  - `200 OK`: `{"order": {...}}`
  - `409 Conflict`: Invalid state machine transition or payment in progress.

### `POST /api/admin/orders/:id/refund`
- **Request Body**: `{"amount_cents": 2500}`
- **Responses**:
  - `200 OK`: `{"order": {...}, "refunded_cents": 2500}`
  - `400 Bad Request`: `REFUND_EXCEEDS_PAID` or non-positive amount.
  - `409 Conflict`: Order is not in a refundable state (`paid`, `shipped`, `delivered`).

### `GET /api/admin/reports/sales`
- **Description**: Counts qualifying orders (`status IN ('paid', 'shipped', 'delivered', 'refunded')`, excluding `'pending'` and `'cancelled'`) and returns net collected revenue: `SUM(paid payments) - SUM(refunds)` across qualifying orders.
- **Responses**:
  - `200 OK`: `{"orders": 45, "revenue_cents": 128500}`

---

## 6. Reviews & Wishlist

### `GET /api/products/:id/reviews`
- **Responses**: `200 OK` with `{items: [{"id": 1, "rating": 5, "body": "...", "created_at": "...", "name": "Jane"}]}`.

### `POST /api/products/:id/reviews`
- **Request Body**: `{"rating": 5, "body": "Excellent quality!"}`
- **Responses**: `201 Created`; `409 Conflict` if user already reviewed this product.

### `GET /api/wishlist`
- **Responses**: `200 OK` with `{items: [...]}`.

### `POST /api/wishlist`
- **Request Body**: `{"productId": 10}`
- **Responses**: `201 Created` with wishlist entry.

### `DELETE /api/wishlist/:productId`
- **Responses**: `204 No Content`.

---

## 7. Health & Readiness

### `GET /health`
- **Responses**: `200 OK` with `{"status": "ok", "uptime": 123.45}`.

### `GET /ready`
- **Responses**: `200 OK` with `{"status": "ready"}` (checks database connectivity).
