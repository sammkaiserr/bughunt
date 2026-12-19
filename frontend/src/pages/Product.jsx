import React, { useEffect, useState, useCallback, useRef } from 'react';
import { useParams, Link } from 'react-router-dom';
import { api } from '../api/client.js';
import { formatPrice } from '../utils/format.js';
import { useAuth } from '../context/AuthContext.jsx';

export default function Product() {
  const { id } = useParams();
  const [product, setProduct] = useState(null);
  const [reviews, setReviews] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  
  const [rating, setRating] = useState(5);
  const [body, setBody] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [reviewError, setReviewError] = useState('');
  const [actionMessage, setActionMessage] = useState('');

  const { user, refreshCartCount } = useAuth();
  const abortControllerRef = useRef(null);
  const requestSeqRef = useRef(0);

  const loadData = useCallback(async () => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }
    const controller = new AbortController();
    abortControllerRef.current = controller;
    const reqSeq = ++requestSeqRef.current;

    setLoading(true);
    setError('');
    try {
      const [prodRes, revRes] = await Promise.all([
        api(`/api/products/${id}`, { signal: controller.signal }),
        api(`/api/products/${id}/reviews`, { signal: controller.signal }),
      ]);
      if (reqSeq !== requestSeqRef.current) return;
      setProduct(prodRes.product);
      setReviews(revRes.items || []);
    } catch (err) {
      if (reqSeq !== requestSeqRef.current || err.name === 'AbortError') return;
      setError(err.message || 'Failed to load product details');
    } finally {
      if (reqSeq === requestSeqRef.current) {
        setLoading(false);
      }
    }
  }, [id]);

  useEffect(() => {
    loadData();
    return () => {
      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
      }
    };
  }, [loadData]);

  const addToCart = async () => {
    setActionMessage('');
    try {
      if (user) {
        await api('/api/cart/items', {
          method: 'POST',
          body: JSON.stringify({ productId: product.id, quantity: 1 }),
        });
      } else {
        const maxAllowed = Math.min(99, product.stock);
        const guestCart = JSON.parse(localStorage.getItem('taskshop_guest_cart') || '[]');
        const idx = guestCart.findIndex(x => x.productId === product.id);
        if (idx >= 0) {
          guestCart[idx].quantity = Math.min(maxAllowed, guestCart[idx].quantity + 1);
        } else {
          guestCart.push({ productId: product.id, quantity: 1 });
        }
        localStorage.setItem('taskshop_guest_cart', JSON.stringify(guestCart));
      }

      await refreshCartCount();
      setActionMessage('Added to cart!');
      setTimeout(() => setActionMessage(''), 2500);
    } catch (err) {
      setError(err.message || 'Failed to add item to cart');
    }
  };

  const handleReviewSubmit = async e => {
    e.preventDefault();
    if (!user) {
      setReviewError('You must be logged in to leave a review.');
      return;
    }

    if (!body.trim()) {
      setReviewError('Please provide a review comment.');
      return;
    }

    setSubmitting(true);
    setReviewError('');
    try {
      const res = await api(`/api/products/${id}/reviews`, {
        method: 'POST',
        body: JSON.stringify({ rating: Number(rating), body: body.trim() }),
      });
      if (res?.review) {
        setReviews(prev => [res.review, ...prev]);
      }
      setRating(5);
      setBody('');
    } catch (err) {
      setReviewError(err.message || 'Failed to submit review');
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <main>
        <div data-testid="loading-spinner" className="loading-spinner">
          Loading product details…
        </div>
      </main>
    );
  }

  if (error || !product) {
    return (
      <main>
        <div data-testid="error-banner" className="error-banner">
          <span>{error || 'Product not found'}</span>
          <button data-testid="retry-btn" onClick={loadData} className="btn-secondary btn-sm">
            Retry
          </button>
        </div>
        <Link to="/" className="btn btn-secondary">
          ← Back to Catalogue
        </Link>
      </main>
    );
  }

  const inStock = product.stock > 0;
  const isLowStock = product.stock > 0 && product.stock <= 5;

  return (
    <main>
      <Link to="/" style={{ color: '#64748b', textDecoration: 'none', fontWeight: 600, display: 'inline-block', marginBottom: '1.5rem' }}>
        ← Back to Catalogue
      </Link>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: '2.5rem', background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: '16px', padding: '2rem', boxShadow: '0 1px 3px rgba(0,0,0,0.05)' }}>
        <div className="product-thumbnail" style={{ height: '340px', margin: 0 }}>
          {product.image_url ? (
            <img src={product.image_url} alt={product.name} />
          ) : (
            <span style={{ fontSize: '4rem', color: '#94a3b8' }}>📦</span>
          )}
          <span className="product-category-tag">{product.category}</span>
        </div>

        <div>
          <h1 data-testid="product-name">{product.name}</h1>
          
          <div data-testid="product-price" className="product-price" style={{ fontSize: '1.75rem', marginBottom: '1rem' }}>
            {formatPrice(product.price_cents)}
          </div>

          <div
            data-testid="product-stock-label"
            className={`product-stock-label ${!inStock ? 'stock-out' : isLowStock ? 'stock-low' : 'stock-in'}`}
            style={{ marginBottom: '1.25rem' }}
          >
            {inStock ? (isLowStock ? `Only ${product.stock} units left in stock` : `${product.stock} units in stock`) : 'Out of stock'}
          </div>

          <p style={{ fontSize: '1rem', lineHeight: 1.6, marginBottom: '2rem', color: '#334155' }}>
            {product.description}
          </p>

          {actionMessage && (
            <div style={{ background: '#ecfdf5', color: '#065f46', padding: '0.65rem 1rem', borderRadius: '8px', marginBottom: '1rem', fontWeight: 600 }}>
              {actionMessage}
            </div>
          )}

          <button
            data-testid="add-to-cart-btn"
            disabled={!inStock}
            onClick={addToCart}
            style={{ width: '100%', maxWidth: '280px', padding: '0.85rem' }}
          >
            {inStock ? 'Add to cart' : 'Out of stock'}
          </button>
        </div>
      </div>

      <div className="reviews-section">
        <h2>Customer Reviews ({reviews.length})</h2>

        {reviews.length === 0 ? (
          <div data-testid="empty-state" className="empty-state" style={{ padding: '2.5rem 1rem', margin: '1rem 0' }}>
            <p>No reviews yet. Be the first to review this product!</p>
          </div>
        ) : (
          <div style={{ marginTop: '1rem' }}>
            {reviews.map(r => (
              <div data-testid="review-item" key={r.id} className="review-item">
                <div className="review-header">
                  <span className="review-author">{r.name || 'Verified Customer'}</span>
                  <span className="review-stars">{'★'.repeat(r.rating) + '☆'.repeat(5 - r.rating)}</span>
                </div>
                {/* Renders purely as text, never dangerouslySetInnerHTML */}
                <p style={{ color: '#334155', whiteSpace: 'pre-wrap' }}>{r.body}</p>
              </div>
            ))}
          </div>
        )}

        <div style={{ marginTop: '2rem', background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: '16px', padding: '1.75rem', maxWidth: '640px' }}>
          <h3 style={{ fontSize: '1.15rem', fontWeight: 700, marginBottom: '1rem' }}>Write a Review</h3>

          {reviewError && (
            <div className="error-banner" style={{ marginBottom: '1rem' }}>
              <span>{reviewError}</span>
            </div>
          )}

          {user ? (
            <form data-testid="review-form" onSubmit={handleReviewSubmit}>
              <div className="form-group">
                <label>Rating</label>
                <select value={rating} onChange={e => setRating(Number(e.target.value))}>
                  <option value={5}>5 Stars - Excellent</option>
                  <option value={4}>4 Stars - Very Good</option>
                  <option value={3}>3 Stars - Average</option>
                  <option value={2}>2 Stars - Poor</option>
                  <option value={1}>1 Star - Terrible</option>
                </select>
              </div>

              <div className="form-group">
                <label>Your Review</label>
                <textarea
                  data-testid="review-body"
                  rows={4}
                  placeholder="Share your experience with this item..."
                  value={body}
                  onChange={e => setBody(e.target.value)}
                  maxLength={1000}
                />
              </div>

              <button data-testid="review-submit" disabled={submitting}>
                {submitting ? 'Submitting…' : 'Submit review'}
              </button>
            </form>
          ) : (
            <p style={{ color: '#64748b' }}>
              Please <Link to="/login" style={{ color: '#2563eb', fontWeight: 600 }}>log in</Link> to write a review.
            </p>
          )}
        </div>
      </div>
    </main>
  );
}
