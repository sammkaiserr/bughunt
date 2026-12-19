import React, { useEffect, useState, useCallback, useRef } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api/client.js';
import { formatPrice } from '../utils/format.js';
import { useAuth } from '../context/AuthContext.jsx';

export default function Cart() {
  const [cart, setCart] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [couponCode, setCouponCode] = useState('');
  const [couponError, setCouponError] = useState('');
  const [busyItem, setBusyItem] = useState(null);

  const { refreshCartCount } = useAuth();

  const loadCart = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const data = await api('/api/cart');
      setCart(data);
      setCouponCode(data.coupon_code || '');
    } catch (err) {
      setError(err.message || 'Failed to load cart');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadCart();
  }, [loadCart]);

  const updateQuantity = async (productId, newQty) => {
    const qtyNum = Number(newQty);
    if (!Number.isSafeInteger(qtyNum) || qtyNum < 1 || qtyNum > 99) return;

    setBusyItem(productId);
    setError('');
    try {
      const data = await api(`/api/cart/items/${productId}`, {
        method: 'PATCH',
        body: JSON.stringify({ quantity: qtyNum }),
      });
      setCart(data);
      setCouponCode(data.coupon_code || '');
      await refreshCartCount();
    } catch (err) {
      setError(err.message || 'Failed to update quantity');
    } finally {
      setBusyItem(null);
    }
  };

  const removeItem = async productId => {
    setBusyItem(productId);
    setError('');
    try {
      const data = await api(`/api/cart/items/${productId}`, {
        method: 'DELETE',
      });
      setCart(data);
      setCouponCode(data.coupon_code || '');
      await refreshCartCount();
    } catch (err) {
      setError(err.message || 'Failed to remove item');
    } finally {
      setBusyItem(null);
    }
  };

  const applyCoupon = async () => {
    if (!couponCode.trim()) return;
    setCouponError('');
    setError('');
    try {
      const data = await api('/api/cart/coupon', {
        method: 'POST',
        body: JSON.stringify({ code: couponCode.trim() }),
      });
      setCart(data);
      setCouponCode(data.coupon_code || '');
    } catch (err) {
      setCouponError(err.message || 'Failed to apply coupon');
    }
  };

  const removeCoupon = async () => {
    setCouponError('');
    setError('');
    try {
      const data = await api('/api/cart/coupon', {
        method: 'DELETE',
      });
      setCart(data);
      setCouponCode('');
    } catch (err) {
      setCouponError(err.message || 'Failed to remove coupon');
    }
  };

  if (loading) {
    return (
      <main>
        <div data-testid="loading-spinner" className="loading-spinner">
          Loading your cart…
        </div>
      </main>
    );
  }

  if (error && !cart) {
    return (
      <main>
        <div data-testid="error-banner" className="error-banner">
          <span>{error}</span>
          <button data-testid="retry-btn" onClick={loadCart} className="btn-secondary btn-sm">
            Retry
          </button>
        </div>
      </main>
    );
  }

  const items = cart?.items || [];
  const hasItems = items.length > 0;

  return (
    <main>
      <h1>Your Shopping Cart</h1>

      {error && (
        <div data-testid="error-banner" className="error-banner">
          <span>{error}</span>
          <button data-testid="retry-btn" onClick={loadCart} className="btn-secondary btn-sm">
            Retry
          </button>
        </div>
      )}

      {!hasItems ? (
        <div data-testid="empty-state" className="empty-state">
          <span style={{ fontSize: '3rem', marginBottom: '1rem' }}>🛒</span>
          <h3>Your cart is empty</h3>
          <p style={{ marginBottom: '1.5rem' }}>Browse our catalogue to add items to your cart.</p>
          <Link to="/" className="btn">
            Explore Products
          </Link>
        </div>
      ) : (
        <div className="cart-layout">
          <div className="cart-items-list">
            {items.map(item => (
              <article data-testid="cart-item" key={item.product_id} className="cart-item-card">
                <div className="cart-item-info">
                  <h3 className="cart-item-title">
                    <Link to={`/products/${item.product_id}`} style={{ color: 'inherit', textDecoration: 'none' }}>
                      {item.name}
                    </Link>
                  </h3>
                  <div className="cart-item-price">
                    {formatPrice(item.price_cents)} each
                  </div>
                </div>

                <div className="cart-item-actions">
                  <input
                    data-testid="cart-qty-input"
                    type="number"
                    min="1"
                    max="99"
                    value={item.quantity}
                    disabled={busyItem === item.product_id}
                    onChange={e => updateQuantity(item.product_id, e.target.value)}
                    className="cart-qty-input"
                  />

                  <button
                    data-testid="cart-remove-btn"
                    disabled={busyItem === item.product_id}
                    onClick={() => removeItem(item.product_id)}
                    className="btn-secondary btn-sm"
                    style={{ color: '#ef4444' }}
                  >
                    Remove
                  </button>
                </div>
              </article>
            ))}
          </div>

          <div className="summary-card">
            <h2>Order Summary</h2>

            <div className="summary-row">
              <span>Subtotal</span>
              <span data-testid="cart-subtotal">{formatPrice(cart.subtotal_cents)}</span>
            </div>

            <div className="summary-row" style={{ color: cart.discount_cents > 0 ? '#10b981' : undefined }}>
              <span>Discount</span>
              <span data-testid="cart-discount">
                {cart.discount_cents > 0 ? `-${formatPrice(cart.discount_cents)}` : formatPrice(0)}
              </span>
            </div>

            <div className="summary-row">
              <span>Estimated Tax (8%)</span>
              <span data-testid="cart-tax">{formatPrice(cart.tax_cents)}</span>
            </div>

            <div className="summary-row">
              <span>Shipping</span>
              <span data-testid="cart-shipping">
                {cart.shipping_cents === 0 ? 'FREE' : formatPrice(cart.shipping_cents)}
              </span>
            </div>

            <div className="summary-row total">
              <span>Total</span>
              <span data-testid="cart-total">{formatPrice(cart.total_cents)}</span>
            </div>

            <div style={{ marginTop: '1.5rem', borderTop: '1px solid #e2e8f0', paddingTop: '1.25rem' }}>
              <label style={{ fontSize: '0.875rem', fontWeight: 600, display: 'block', marginBottom: '0.5rem' }}>
                Promotional Coupon
              </label>

              <div className="coupon-section">
                <input
                  data-testid="coupon-input"
                  type="text"
                  placeholder="e.g. SAVE10"
                  value={couponCode}
                  onChange={e => setCouponCode(e.target.value.toUpperCase())}
                />
                <button data-testid="coupon-apply-btn" onClick={applyCoupon} className="btn-secondary">
                  Apply
                </button>
              </div>

              {cart.coupon_code && (
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', background: '#ecfdf5', padding: '0.4rem 0.75rem', borderRadius: '6px', fontSize: '0.85rem', color: '#065f46' }}>
                  <span>Coupon <strong>{cart.coupon_code}</strong> active</span>
                  <button onClick={removeCoupon} style={{ background: 'none', border: 'none', color: '#ef4444', cursor: 'pointer', padding: 0, fontWeight: 700 }}>
                    ✕
                  </button>
                </div>
              )}

              {couponError && (
                <div style={{ color: '#ef4444', fontSize: '0.825rem', marginTop: '0.4rem' }}>
                  {couponError}
                </div>
              )}
            </div>

            <Link
              to="/checkout"
              className="btn"
              style={{ width: '100%', marginTop: '1.5rem', textAlign: 'center', textDecoration: 'none' }}
            >
              Proceed to Checkout
            </Link>
          </div>
        </div>
      )}
    </main>
  );
}
