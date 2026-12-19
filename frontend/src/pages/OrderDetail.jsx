import React, { useEffect, useState, useCallback } from 'react';
import { useParams, Link } from 'react-router-dom';
import { api } from '../api/client.js';
import { formatPrice } from '../utils/format.js';
import { useAuth } from '../context/AuthContext.jsx';

export default function OrderDetail() {
  const { id } = useParams();
  const [order, setOrder] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [actionError, setActionError] = useState('');
  const [cancelling, setCancelling] = useState(false);
  const { ready } = useAuth();

  const loadOrder = useCallback(async () => {
    setLoading(true);
    setError('');
    setActionError('');
    try {
      const data = await api(`/api/orders/${id}`);
      setOrder(data.order);
    } catch (err) {
      setError(err.message || 'Failed to load order details');
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    if (ready) {
      loadOrder();
    }
  }, [ready, loadOrder]);

  const cancelOrder = async () => {
    if (!window.confirm('Are you sure you want to cancel this order? Items will be restocked.')) {
      return;
    }
    setCancelling(true);
    setActionError('');
    try {
      const data = await api(`/api/orders/${id}/cancel`, { method: 'POST' });
      setOrder(data.order);
    } catch (err) {
      setActionError(err.message || 'Failed to cancel order');
    } finally {
      setCancelling(false);
    }
  };

  if (loading) {
    return (
      <main>
        <div data-testid="loading-spinner" className="loading-spinner">
          Loading order details…
        </div>
      </main>
    );
  }

  if (error || !order) {
    return (
      <main>
        <div data-testid="error-banner" className="error-banner">
          <span>{error || 'Order not found'}</span>
          <button data-testid="retry-btn" onClick={loadOrder} className="btn-secondary btn-sm">
            Retry
          </button>
        </div>
        <Link to="/orders" className="btn btn-secondary">
          ← Back to Orders
        </Link>
      </main>
    );
  }

  const canCancel = ['pending', 'paid'].includes(order.status);

  return (
    <main>
      <Link to="/orders" style={{ color: '#64748b', textDecoration: 'none', fontWeight: 600, display: 'inline-block', marginBottom: '1.5rem' }}>
        ← Back to Orders
      </Link>

      {actionError && (
        <div data-testid="error-banner" className="error-banner" style={{ maxWidth: '800px', margin: '0 auto 1rem' }}>
          <span>{actionError}</span>
          <button data-testid="retry-btn" onClick={loadOrder} className="btn-secondary btn-sm">
            Refresh
          </button>
        </div>
      )}

      <div style={{ background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: '16px', padding: '2rem', boxShadow: '0 1px 3px rgba(0,0,0,0.05)', maxWidth: '800px', margin: '0 auto' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.5rem', borderBottom: '1px solid #e2e8f0', paddingBottom: '1.25rem' }}>
          <div>
            <h1>Order #{order.id}</h1>
            <p style={{ color: '#64748b', fontSize: '0.9rem' }}>
              Placed on {new Date(order.created_at).toLocaleString()}
            </p>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '1rem' }}>
            <span className={`status-badge status-${order.status}`}>
              {order.status}
            </span>

            {canCancel && (
              <button
                data-testid="order-cancel-btn"
                disabled={cancelling}
                onClick={cancelOrder}
                className="btn-danger btn-sm"
              >
                {cancelling ? 'Cancelling…' : 'Cancel order'}
              </button>
            )}
          </div>
        </div>

        <h2>Order Items</h2>
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem', marginBottom: '2rem' }}>
          {order.items?.map(item => (
            <div
              key={item.id}
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                padding: '0.75rem 1rem',
                background: '#f8fafc',
                borderRadius: '8px',
              }}
            >
              <div>
                <span style={{ fontWeight: 600, color: '#0f172a' }}>{item.name}</span>
                <span style={{ color: '#64748b', marginLeft: '0.5rem' }}>× {item.quantity}</span>
              </div>
              <span style={{ fontWeight: 700, color: '#2563eb' }}>
                {formatPrice(item.unit_price_cents * item.quantity)}
              </span>
            </div>
          ))}
        </div>

        <h2>Financial Summary</h2>
        <div className="summary-card" style={{ boxShadow: 'none', background: '#f8fafc' }}>
          <div className="summary-row">
            <span>Subtotal</span>
            <span>{formatPrice(order.subtotal_cents)}</span>
          </div>
          {order.discount_cents > 0 && (
            <div className="summary-row" style={{ color: '#10b981' }}>
              <span>Coupon Discount ({order.coupon_code})</span>
              <span>-{formatPrice(order.discount_cents)}</span>
            </div>
          )}
          <div className="summary-row">
            <span>Sales Tax (8%)</span>
            <span>{formatPrice(order.tax_cents)}</span>
          </div>
          <div className="summary-row">
            <span>Shipping</span>
            <span>{order.shipping_cents === 0 ? 'FREE' : formatPrice(order.shipping_cents)}</span>
          </div>
          <div className="summary-row total">
            <span>Grand Total</span>
            <span>{formatPrice(order.total_cents)}</span>
          </div>
        </div>

        {order.payment_ref && (
          <div style={{ marginTop: '1.5rem', fontSize: '0.85rem', color: '#64748b' }}>
            Payment Reference: <code>{order.payment_ref}</code>
          </div>
        )}
      </div>
    </main>
  );
}
