import React, { useEffect, useState, useCallback } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api/client.js';
import { formatPrice } from '../utils/format.js';
import { useAuth } from '../context/AuthContext.jsx';

export default function Orders() {
  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const { ready } = useAuth();
  const loadOrders = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const data = await api('/api/orders');
      setOrders(data.items || []);
    } catch (err) {
      setError(err.message || 'Failed to load orders');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (ready) {
      loadOrders();
    }
  }, [ready, loadOrders]);

  const getStatusClass = status => {
    const map = {
      paid: 'status-paid',
      pending: 'status-pending',
      shipped: 'status-shipped',
      delivered: 'status-delivered',
      cancelled: 'status-cancelled',
      refunded: 'status-refunded',
    };
    return map[status] || 'status-pending';
  };

  if (loading) {
    return (
      <main>
        <div data-testid="loading-spinner" className="loading-spinner">
          Loading your order history…
        </div>
      </main>
    );
  }

  return (
    <main>
      <h1>Your Orders</h1>

      {error && (
        <div data-testid="error-banner" className="error-banner">
          <span>{error}</span>
          <button data-testid="retry-btn" onClick={loadOrders} className="btn-secondary btn-sm">
            Retry
          </button>
        </div>
      )}

      {orders.length === 0 ? (
        <div data-testid="empty-state" className="empty-state">
          <span style={{ fontSize: '3rem', marginBottom: '1rem' }}>📦</span>
          <h3>No orders yet</h3>
          <p style={{ marginBottom: '1.5rem' }}>You have not placed any orders so far.</p>
          <Link to="/" className="btn">
            Start Shopping
          </Link>
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          {orders.map(order => (
            <div
              data-testid="order-row"
              key={order.id}
              style={{
                background: '#ffffff',
                border: '1px solid #e2e8f0',
                borderRadius: '12px',
                padding: '1.25rem 1.5rem',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                boxShadow: '0 1px 3px rgba(0,0,0,0.05)',
              }}
            >
              <div>
                <div style={{ fontWeight: 700, fontSize: '1.05rem', marginBottom: '0.25rem' }}>
                  <Link to={`/orders/${order.id}`} style={{ color: '#2563eb', textDecoration: 'none' }}>
                    Order #{order.id}
                  </Link>
                </div>
                <div style={{ fontSize: '0.85rem', color: '#64748b' }}>
                  Placed on {new Date(order.created_at).toLocaleDateString()} · {order.items?.length || 0} item(s)
                </div>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: '1.5rem' }}>
                <span className={`status-badge ${getStatusClass(order.status)}`}>
                  {order.status}
                </span>

                <span
                  data-testid="order-total"
                  style={{ fontWeight: 800, fontSize: '1.15rem', color: '#0f172a' }}
                >
                  {formatPrice(order.total_cents)}
                </span>

                <Link to={`/orders/${order.id}`} className="btn btn-secondary btn-sm">
                  View
                </Link>
              </div>
            </div>
          ))}
        </div>
      )}
    </main>
  );
}
