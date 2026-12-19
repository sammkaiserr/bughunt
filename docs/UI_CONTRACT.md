# TaskShop UI Contract & Test ID Specifications

This document defines the contract for all user-facing pages, interactive controls, and their required `data-testid` attributes.

---

## 1. Required `data-testid` Reference Table

| Test ID | Element Type | Page / Component | Purpose |
| :--- | :--- | :--- | :--- |
| `nav-cart-badge` | `<a>` Link | Global `Nav` | Displays link to `/cart` and dynamic total items count badge |
| `nav-login` | `<a>` Link | Global `Nav` | Navigates unauthenticated users to `/login` |
| `nav-logout` | `<button>` | Global `Nav` | Logs out the active user and clears session state |
| `search-input` | `<input>` | `Catalogue` | Text input for live product search (300ms debounce) |
| `category-filter` | `<select>` | `Catalogue` | Category selection dropdown |
| `sort-select` | `<select>` | `Catalogue` | Sorting selector (`price_asc`, `price_desc`, `name`, `newest`) |
| `product-card` | `<article>` | `Catalogue` | Individual product card container |
| `product-name` | `<h2>` / `<a>` | `Catalogue` / `Product` | Product title header |
| `product-price` | `<div>` / `<span>` | `Catalogue` / `Product` | Formatted currency price (`$XX.YY`) |
| `product-stock-label` | `<div>` / `<span>` | `Catalogue` / `Product` | Stock badge: `"X in stock"`, `"Only X left"`, or `"Out of stock"` |
| `add-to-cart-btn` | `<button>` | `Catalogue` / `Product` | Adds 1 unit to cart; **disabled** & labeled `"Out of stock"` when stock is 0 |
| `cart-item` | `<article>` | `Cart` | Row representing an item in the shopping cart |
| `cart-qty-input` | `<input>` | `Cart` | Numeric input for updating item quantity ($1 \dots 99$) |
| `cart-remove-btn` | `<button>` | `Cart` | Removes item from cart |
| `cart-subtotal` | `<span>` / `<p>` | `Cart` | Formatted pre-discount subtotal |
| `cart-discount` | `<span>` / `<p>` | `Cart` | Formatted coupon discount amount |
| `cart-tax` | `<span>` / `<p>` | `Cart` | Formatted 8% sales tax amount |
| `cart-shipping` | `<span>` / `<p>` | `Cart` | Formatted shipping fee or `"FREE"` |
| `cart-total` | `<span>` / `<p>` | `Cart` | Grand total required to checkout |
| `coupon-input` | `<input>` | `Cart` | Text input for promotional coupon code |
| `coupon-apply-btn` | `<button>` | `Cart` | Triggers coupon validation and application |
| `checkout-name` | `<input>` | `Checkout` | Full name input |
| `checkout-email` | `<input>` | `Checkout` | Email address input |
| `checkout-address` | `<input>` | `Checkout` | Shipping street address input |
| `checkout-zip` | `<input>` | `Checkout` | Postal code input (validated 5-10 digits) |
| `checkout-card` | `<input>` | `Checkout` | Test card input (must equal `4242424242424242`) |
| `checkout-submit` | `<button>` | `Checkout` | Authorizes payment and places order; disabled during submit |
| `checkout-error-validation` | `<div>` / `<p>` | `Checkout` | Displays inline or banner form validation failure |
| `order-row` | `<div>` / `<p>` | `Orders` | Row representing a placed order |
| `order-total` | `<span>` | `Orders` | Order grand total |
| `order-cancel-btn` | `<button>` | `OrderDetail` | Cancels order when in `pending` or `paid` status |
| `error-banner` | `<div>` / `<p>` | Universal | Error state display |
| `retry-btn` | `<button>` | Universal | Triggers re-fetch on network/data error |
| `loading-spinner` | `<div>` / `<p>` | Universal | Loading indicator during data fetches |
| `empty-state` | `<div>` / `<p>` | Universal | Displayed when items/orders list is empty |
| `review-form` | `<form>` | `Product` | Customer review submission form |
| `review-body` | `<textarea>` | `Product` | Review text comment input |
| `review-submit` | `<button>` | `Product` | Submits customer review |
| `review-item` | `<div>` / `<p>` | `Product` | Customer review entry (rendered as safe text, never HTML) |
| `login-email` | `<input>` | `Login` | Email input |
| `login-password` | `<input>` | `Login` | Password input |
| `login-submit` | `<button>` | `Login` | Submits login credentials |
| `register-submit` | `<button>` | `Register` | Submits user registration |
| `admin-product-row` | `<tr>` / `<p>` | `Admin` | Product row in administrative product manager |
| `admin-status-select` | `<select>` | `Admin` | Dropdown for manual order fulfillment transitions (`shipped`, `delivered`, `cancelled`; payment/refund use checkout & `admin-refund-btn`) |
| `admin-refund-btn` | `<button>` | `Admin` | Opens refund prompt and issues refund |

---

## 2. Behavioral UX Contracts

1. **Authentication Context**:
   - Access token stored in JavaScript memory only.
   - Refreshed silently on boot and upon 401 responses via cookie.
   - Guest cart created before login is merged automatically upon successful login or registration.
2. **Search Debounce & Stale Response Cancellation**:
   - `search-input` debounces network requests by 300 ms.
   - Any prior in-flight request is immediately aborted via `AbortController` when query parameters change, preventing stale responses from overriding newer inputs.
3. **Price Formatting**:
   - All prices formatted strictly via `utils/format.js`: `formatPrice(cents)`.
   - Never exposes raw cents (e.g. `1999` $\rightarrow$ `"$19.99"`).
4. **Safety & Sanitization**:
   - Customer review bodies and user inputs render strictly as text children.
   - `dangerouslySetInnerHTML` is never used anywhere in the frontend.
