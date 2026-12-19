import React, { useEffect, useState, useCallback } from 'react';
import { api } from '../api/client.js';
import { formatPrice } from '../utils/format.js';
import { useAuth } from '../context/AuthContext.jsx';
import { Link } from 'react-router-dom';

export default function Admin() {
  const { user } = useAuth();
  const [activeTab, setActiveTab] = useState('orders'); // 'orders' | 'products'

  const [orders, setOrders] = useState([]);
  const [products, setProducts] = useState([]);
  const [report, setReport] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [actionSuccess, setActionSuccess] = useState('');

  // New/Edit product form state
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [editingProduct, setEditingProduct] = useState(null);
  const [productForm, setProductForm] = useState({
    name: '',
    description: '',
    price_cents: 1999,
    stock: 20,
    category: 'Electronics',
  });
  const [imageFile, setImageFile] = useState(null);

  const loadData = useCallback(async (isInitial = false) => {
    if (isInitial) setLoading(true);
    setError('');
    try {
      const [ordersRes, productsRes, reportRes] = await Promise.all([
        api('/api/admin/orders'),
        api('/api/products?limit=100'),
        api('/api/admin/reports/sales'),
      ]);
      setOrders(ordersRes.items || []);
      setProducts(productsRes.items || []);
      setReport(reportRes);
    } catch (err) {
      setError(err.message || 'Failed to load administrative data');
    } finally {
      setLoading(false);
    }
  }, []);

  const userRole = user?.role;
  const userId = user?.id;

  useEffect(() => {
    if (userRole === 'admin') {
      loadData(true);
    }
  }, [userRole, userId, loadData]);

  if (!user || user.role !== 'admin') {
    return (
      <main>
        <div data-testid="error-banner" className="error-banner">
          <span>Access Denied: Administrative privileges required.</span>
        </div>
        <Link to="/" className="btn btn-secondary">
          ← Return to Storefront
        </Link>
      </main>
    );
  }

  const handleStatusChange = async (orderId, newStatus) => {
    setError('');
    setActionSuccess('');
    try {
      await api(`/api/admin/orders/${orderId}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status: newStatus }),
      });
      setActionSuccess(`Order #${orderId} status updated to '${newStatus}'`);
      await loadData(false);
    } catch (err) {
      setError(err.message || 'Failed to update order status');
    }
  };

  const handleRefund = async order => {
    const defaultRefund = order.total_cents;
    const input = window.prompt(
      `Enter refund amount in cents (max: ${defaultRefund} cents = ${formatPrice(defaultRefund)}):`,
      String(defaultRefund)
    );
    if (!input) return;

    const amount = Number(input);
    if (!Number.isSafeInteger(amount) || amount <= 0) {
      alert('Please enter a valid positive integer in cents.');
      return;
    }

    setError('');
    setActionSuccess('');
    try {
      await api(`/api/admin/orders/${order.id}/refund`, {
        method: 'POST',
        body: JSON.stringify({ amount_cents: amount }),
      });
      setActionSuccess(`Successfully refunded ${formatPrice(amount)} for Order #${order.id}`);
      await loadData(false);
    } catch (err) {
      setError(err.message || 'Refund processing failed');
    }
  };

  const handleSaveProduct = async e => {
    e.preventDefault();
    setError('');
    setActionSuccess('');
    try {
      let savedProduct;
      if (editingProduct) {
        const res = await api(`/api/products/${editingProduct.id}`, {
          method: 'PUT',
          body: JSON.stringify(productForm),
        });
        savedProduct = res.product;
        setActionSuccess(`Product '${savedProduct.name}' updated!`);
      } else {
        const res = await api('/api/products', {
          method: 'POST',
          body: JSON.stringify(productForm),
        });
        savedProduct = res.product;
        setActionSuccess(`Product '${savedProduct.name}' created!`);
      }

      if (imageFile && savedProduct?.id) {
        const formData = new FormData();
        formData.append('image', imageFile);
        await api(`/api/products/${savedProduct.id}/image`, {
          method: 'POST',
          body: formData,
        });
      }

      setShowCreateModal(false);
      setEditingProduct(null);
      setImageFile(null);
      await loadData(false);
    } catch (err) {
      setError(err.message || 'Failed to save product');
    }
  };

  const handleDeleteProduct = async id => {
    if (!window.confirm('Are you sure you want to delete this product?')) return;
    setError('');
    try {
      await api(`/api/products/${id}`, { method: 'DELETE' });
      setActionSuccess('Product deleted successfully');
      await loadData(false);
    } catch (err) {
      setError(err.message || 'Failed to delete product');
    }
  };

  return (
    <main>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.5rem' }}>
        <div>
          <h1>Administration Dashboard</h1>
          <p style={{ color: '#64748b' }}>Manage products, orders, refunds, and view sales metrics</p>
        </div>

        <button onClick={() => { setEditingProduct(null); setProductForm({ name: '', description: '', price_cents: 1999, stock: 20, category: 'Electronics' }); setShowCreateModal(true); }}>
          + Add New Product
        </button>
      </div>

      {actionSuccess && (
        <div style={{ background: '#ecfdf5', color: '#065f46', padding: '0.75rem 1.25rem', borderRadius: '10px', marginBottom: '1.5rem', fontWeight: 600 }}>
          {actionSuccess}
        </div>
      )}

      {error && (
        <div data-testid="error-banner" className="error-banner">
          <span>{error}</span>
          <button data-testid="retry-btn" onClick={() => loadData(true)} className="btn-secondary btn-sm">
            Retry
          </button>
        </div>
      )}

      {/* METRICS CARDS */}
      <div className="admin-stats-grid">
        <div className="stat-card">
          <div className="stat-title">Total Orders Placed</div>
          <div className="stat-value">{report?.orders ?? orders.length}</div>
        </div>

        <div className="stat-card">
          <div className="stat-title">Total Sales Revenue</div>
          <div className="stat-value">{formatPrice(report?.revenue_cents ?? 0)}</div>
        </div>

        <div className="stat-card">
          <div className="stat-title">Catalog Inventory</div>
          <div className="stat-value">{products.length} Items</div>
        </div>
      </div>

      {/* TABS */}
      <div style={{ display: 'flex', gap: '0.5rem', marginBottom: '1.5rem', borderBottom: '1px solid #e2e8f0', paddingBottom: '0.5rem' }}>
        <button
          className={activeTab === 'orders' ? 'btn' : 'btn-secondary'}
          onClick={() => setActiveTab('orders')}
        >
          Orders & Fulfillment ({orders.length})
        </button>
        <button
          className={activeTab === 'products' ? 'btn' : 'btn-secondary'}
          onClick={() => setActiveTab('products')}
        >
          Products Catalog ({products.length})
        </button>
      </div>

      {loading ? (
        <div data-testid="loading-spinner" className="loading-spinner">
          Loading dashboard data…
        </div>
      ) : activeTab === 'orders' ? (
        /* ORDERS MANAGEMENT */
        <div style={{ overflowX: 'auto' }}>
          {orders.length === 0 ? (
            <div data-testid="empty-state" className="empty-state" style={{ padding: '2rem' }}>
              <p>No customer orders yet.</p>
            </div>
          ) : (
            <table className="admin-table">
              <thead>
                <tr>
                  <th>ID</th>
                  <th>User / Date</th>
                  <th>Total</th>
                  <th>Current Status</th>
                  <th>Status Action</th>
                  <th>Refund</th>
                </tr>
              </thead>
              <tbody>
                {orders.map(o => (
                  <tr key={o.id}>
                    <td><strong>#{o.id}</strong></td>
                    <td>
                      <div>User #{o.user_id}</div>
                      <div style={{ fontSize: '0.8rem', color: '#64748b' }}>
                        {new Date(o.created_at).toLocaleDateString()}
                      </div>
                    </td>
                    <td><strong>{formatPrice(o.total_cents)}</strong></td>
                    <td>
                      <span className={`status-badge status-${o.status}`}>
                        {o.status}
                      </span>
                    </td>
                    <td>
                      <select
                        data-testid="admin-status-select"
                        value={o.status}
                        onChange={e => handleStatusChange(o.id, e.target.value)}
                        style={{ padding: '0.35rem 0.6rem', fontSize: '0.85rem', width: 'auto' }}
                      >
                        <option value={o.status}>{o.status}</option>
                        {({
                          pending: ['cancelled'],
                          paid: ['shipped', 'cancelled'],
                          shipped: ['delivered'],
                          delivered: [],
                          cancelled: [],
                          refunded: [],
                        }[o.status] || []).map(x => (
                          <option key={x} value={x}>{x}</option>
                        ))}
                      </select>
                    </td>
                    <td>
                      {['paid', 'shipped', 'delivered'].includes(o.status) && (
                        <button
                          data-testid="admin-refund-btn"
                          onClick={() => handleRefund(o)}
                          className="btn-secondary btn-sm"
                          style={{ color: '#7c3aed' }}
                        >
                          Refund
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      ) : (
        /* PRODUCTS MANAGEMENT */
        <div>
          <div style={{ overflowX: 'auto' }}>
            <table className="admin-table">
              <thead>
                <tr>
                  <th>Product Details</th>
                  <th>Category</th>
                  <th>Price</th>
                  <th>Stock</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {products.map(p => (
                  <tr data-testid="admin-product-row" key={p.id}>
                    <td>
                      <div style={{ fontWeight: 700 }}>{p.name}</div>
                      <div style={{ fontSize: '0.8rem', color: '#64748b' }}>ID: #{p.id}</div>
                    </td>
                    <td><span className="product-category-tag" style={{ position: 'static' }}>{p.category}</span></td>
                    <td><strong>{formatPrice(p.price_cents)}</strong></td>
                    <td>
                      <span className={`status-badge ${p.stock > 0 ? 'status-paid' : 'status-cancelled'}`}>
                        {p.stock} in stock
                      </span>
                    </td>
                    <td>
                      <div style={{ display: 'flex', gap: '0.5rem' }}>
                        <button
                          className="btn-secondary btn-sm"
                          onClick={() => {
                            setEditingProduct(p);
                            setProductForm({
                              name: p.name,
                              description: p.description || '',
                              price_cents: p.price_cents,
                              stock: p.stock,
                              category: p.category,
                            });
                            setShowCreateModal(true);
                          }}
                        >
                          Edit
                        </button>
                        <button
                          className="btn-danger btn-sm"
                          onClick={() => handleDeleteProduct(p.id)}
                        >
                          Delete
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* CREATE / EDIT PRODUCT MODAL */}
      {showCreateModal && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 100, padding: '1rem' }}>
          <div style={{ background: '#ffffff', borderRadius: '16px', maxWidth: '520px', width: '100%', padding: '2rem', boxShadow: '0 20px 25px -5px rgba(0,0,0,0.2)' }}>
            <h2>{editingProduct ? 'Edit Product' : 'Add New Product'}</h2>
            
            <form onSubmit={handleSaveProduct}>
              <div className="form-group">
                <label>Product Name</label>
                <input
                  type="text"
                  required
                  value={productForm.name}
                  onChange={e => setProductForm({ ...productForm, name: e.target.value })}
                />
              </div>

              <div className="form-group">
                <label>Description</label>
                <textarea
                  rows={3}
                  value={productForm.description}
                  onChange={e => setProductForm({ ...productForm, description: e.target.value })}
                />
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem' }}>
                <div className="form-group">
                  <label>Price in Cents (e.g. 1999 = $19.99)</label>
                  <input
                    type="number"
                    min="0"
                    required
                    value={productForm.price_cents}
                    onChange={e => setProductForm({ ...productForm, price_cents: Number(e.target.value) })}
                  />
                </div>

                <div className="form-group">
                  <label>Stock Quantity</label>
                  <input
                    type="number"
                    min="0"
                    required
                    value={productForm.stock}
                    onChange={e => setProductForm({ ...productForm, stock: Number(e.target.value) })}
                  />
                </div>
              </div>

              <div className="form-group">
                <label>Category</label>
                <input
                  type="text"
                  required
                  value={productForm.category}
                  onChange={e => setProductForm({ ...productForm, category: e.target.value })}
                />
              </div>

              <div className="form-group">
                <label>Product Image (Optional PNG/JPG/WEBP)</label>
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  onChange={e => setImageFile(e.target.files?.[0] || null)}
                />
              </div>

              <div style={{ display: 'flex', gap: '1rem', justifyContent: 'flex-end', marginTop: '1.5rem' }}>
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() => setShowCreateModal(false)}
                >
                  Cancel
                </button>
                <button type="submit">
                  {editingProduct ? 'Save Changes' : 'Create Product'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </main>
  );
}
