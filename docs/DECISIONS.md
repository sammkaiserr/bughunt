# TaskShop Architectural & Engineering Decisions

This document records the architectural decisions, design patterns, and domain choices made while building TaskShop from scratch as a production-quality e-commerce reference application and debugging benchmark.

---

## 1. Monorepo Structure & Package Workspaces

- **Decision**: Implemented npm workspaces with three discrete packages (`backend`, `frontend`, `stubs`) in a single monorepo.
- **Rationale**:
  - Eliminates polyrepo synchronization overhead while maintaining strict boundary separation.
  - Enables zero-setup startup (`npm install && npm run seed && npm run dev`) across Windows, macOS, and Linux without requiring Docker or third-party cloud services.
  - Stubs run as isolated HTTP microservices on ports `5101` and `5102`, mirroring real external service integration boundaries.

---

## 2. SQLite Database & Transaction Isolation

- **Decision**: Employed `better-sqlite3` with `PRAGMA foreign_keys = ON`, `PRAGMA journal_mode = WAL`, and `busy_timeout = 5000`.
- **Handling Asynchronous Boundaries Across SQLite Transactions**:
  - `better-sqlite3` is synchronous. Holding an open SQLite transaction across asynchronous network calls (`await fetch(...)`) causes thread lock contention and database lock timeouts.
  - **Pattern**: Implemented a **Two-Phase Reservation with Compensation** pattern:
    1. First synchronous transaction: validate cart, reserve stock with atomic SQL (`stock = stock - ? WHERE id = ? AND stock >= ?`), redeem coupon, and persist order in `pending` state.
    2. Await external payment gateway with `AbortController` timeout (`PAYMENT_TIMEOUT_MS`).
    3. If payment succeeds: in a second synchronous transaction, mark order `paid`, record payment reference, and clear cart.
    4. If payment fails/times out/declines: in a second synchronous transaction, compensate by deleting the pending order row and line items (ensuring **no order row** remains), restoring stock atomically, and releasing the coupon.

---

## 3. Query Count Instrumentation & N+1 Prevention

- **Decision**: Implemented transparent query tracking via `AsyncLocalStorage` and an ES6 `Proxy` wrapping `better-sqlite3` statement preparation when `TEST_MODE=true`.
- **Implementation**:
  - `queryTracker.run({ count: 0 }, ...)` scopes query counts to individual HTTP requests.
  - The `Proxy` intercepts execution methods (`run`, `get`, `all`, `iterate`) and increments the request's counter.
  - An Express middleware attaches the `X-Query-Count` response header.
  - **Orders List Optimization**: The orders list endpoint uses a batched SQL query with an `IN (?, ?, ...)` clause for order items, guaranteeing that fetching 50 orders executes $\le 3$ SQL queries, completely eliminating the N+1 query problem.

---

## 4. Payment Client Resilience & Bounded Retries

- **Decision**: Implemented exponential backoff with random jitter and an absolute cap of 3 total attempts for idempotent payment calls.
- **Rules**:
  - `402 Payment Required` (card decline) is non-retryable and aborts immediately.
  - Network timeouts abort via `AbortController` at `PAYMENT_TIMEOUT_MS` (3000ms) and throw `504 Gateway Timeout` immediately, ensuring resilience test completion within $\sim 3.5\text{s}$.
  - Network connection failures and HTTP `5xx` responses retry up to 2 times (total 3 attempts) with jitter before failing with a clean `502 Bad Gateway` JSON error.
  - The payment client hit count never exceeds 3 per checkout attempt.

---

## 5. Security & Authentication Architecture

- **Decision**: Implemented dual-token authentication:
  - **Access Token**: Short-lived (15 minutes) signed JWT with HS256 (`algorithms: ['HS256']` pinned during verification). Kept strictly in frontend module memory (never in `localStorage`).
  - **Refresh Token**: 32-byte cryptographically random string (`crypto.randomBytes(32)`), stored as a SHA-256 hash in SQLite, transmitted via an `httpOnly`, `SameSite=Lax`, secure cookie.
  - **Single-Use Password Reset**: 32-byte random hex tokens with 30-minute expiry, atomically marked `used_at = now()` inside a transaction (`WHERE id=? AND used_at IS NULL`, checking `.changes === 1`); revokes all active `refresh_tokens` for that user upon reset.
  - **No Password Hash Leakage**: Password hashes are stripped from all queries and responses.
  - **Identical 401 Responses**: Prevents account enumeration by returning identical JSON error codes and messages for unknown emails and wrong passwords.
  - **Refresh Token Replay Detection**: Replaying an already-revoked refresh token revokes the user's entire active refresh-token family and returns `401`.
  - **Rate Limiting**: Configured `express-rate-limit` for 5 login attempts per minute per IP + trimmed lowercase email, returning `429 Too Many Requests` with a `Retry-After` header (non-string email inputs return `400`).

---

## 6. Frontend State & Modern Aesthetics

- **Decision**: Pure React 18 without external state libraries (using React Context + `useState` / `useReducer` only), styled with a bespoke modern design system in `frontend/src/style.css`.
- **Key UX Features**:
  - **Live Search**: 300 ms debounce with `AbortController` cancellation to eliminate stale asynchronous query race conditions.
  - **Guest Cart Merging**: Unauthenticated users can assemble a cart locally; upon login or registration, local items are automatically synced to the server cart.
  - **Safety**: Reviews render exclusively as text children, strictly banning `dangerouslySetInnerHTML`.
  - **Admin Workspace**: Complete product CRUD with image upload, order state transitions, and partial/full refund capabilities.
  - **All test IDs**: Every required interactive element carries its exact `data-testid` specified in `docs/UI_CONTRACT.md`.

---

## 7. Frontend Refresh Token Concurrency & Re-render Loop Prevention

- **Problem**: In concurrent scenarios or dashboard pages where multiple API calls trigger upon mount (e.g. `Promise.all([api('/api/admin/orders'), api('/api/products'), api('/api/admin/reports/sales')])`), if tokens expired, multiple 401s raced to call `/api/auth/refresh`. Because refresh tokens rotate on single use, racing refresh calls invalidated each other, leading to repeated 401s, clearing of user credentials, triggering `useEffect` re-runs, and infinite re-render "loading data..." loops.
- **Fix**:
  1. **Deduplicated Silent Refresh**: Exported `refreshSession()` sharing a single in-flight `refreshPromise` in `frontend/src/api/client.js`, used by both `AuthContext` boot mount and `401` silent retry handlers.
  2. **Decoupled User Ref, Auth Epoch & Merge Gate**: Stabilized `refreshCartCount` via `useRef(user)` + `authEpochRef` (preventing stale `/api/cart` responses after logout) and coordinated `Cart.jsx`/`Orders.jsx`/`OrderDetail.jsx` with `ready` and `awaitPendingMerge()`.
  3. **Isolated Admin Initial Load**: Decoupled `Admin.jsx` dashboard fetching to depend strictly on primitive identity properties `[userRole, userId]`, separating the full initial spinner from subsequent background tab/action refreshes.
