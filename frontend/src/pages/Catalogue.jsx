import React, { useEffect, useState, useCallback, useRef } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api/client.js';
import { formatPrice } from '../utils/format.js';
import { useAuth } from '../context/AuthContext.jsx';

export default function Catalogue() {
  const [q, setQ] = useState('');
  const [category, setCategory] = useState('');
  const [sort, setSort] = useState('newest');
  const [page, setPage] = useState(1);
  const [categories, setCategories] = useState([]);
  
  const [items, setItems] = useState([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [actionMessage, setActionMessage] = useState('');

  const { user, refreshCartCount } = useAuth();
  const abortControllerRef = useRef(null);
  const requestSeqRef = useRef(0);

  // Load categories
  useEffect(() => {
    api('/api/categories')
      .then(d => {
        if (d?.items) setCategories(d.items);
      })
      .catch(() => {});
  }, []);

  // Fetch products with 300ms debounce & cancellation of stale requests
  const fetchProducts = useCallback(() => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }

    const controller = new AbortController();
    abortControllerRef.current = controller;
    const reqSeq = ++requestSeqRef.current;

    setLoading(true);
    setError('');

    const params = new URLSearchParams();
    if (q.trim()) params.set('q', q.trim());
    if (category) params.set('category', category);
    if (sort) params.set('sort', sort);
    params.set('page', String(page));
    params.set('limit', '20');

    api(`/api/products?${params.toString()}`, { signal: controller.signal })
      .then(data => {
        if (reqSeq !== requestSeqRef.current) return;
        setItems(data.items || []);
        setTotal(data.total || 0);
        setError('');
      })
      .catch(err => {
        if (reqSeq !== requestSeqRef.current) return;
        if (err.name !== 'AbortError') {
          setError(err.message || 'Failed to load products');
        }
      })
      .finally(() => {
        if (reqSeq === requestSeqRef.current) {
          setLoading(false);
        }
      });
  }, [q, category, sort, page]);

  useEffect(() => {
    const timer = setTimeout(() => {
      fetchProducts();
    }, 300);

    return () => {
      clearTimeout(timer);
      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
      }
    };
  }, [fetchProducts]);

  const addToCart = async productId => {
    setActionMessage('');
    try {
      if (user) {
        await api('/api/cart/items', {
          method: 'POST',
          body: JSON.stringify({ productId, quantity: 1 }),
        });
      } else {
        // Guest cart in localStorage bounded by 99 and available product stock
        const productItem = items.find(x => x.id === productId);
        const maxAllowed = Math.min(99, productItem ? productItem.stock : 99);
        const guestCart = JSON.parse(localStorage.getItem('taskshop_guest_cart') || '[]');
        const idx = guestCart.findIndex(x => x.productId === productId);
        if (idx >= 0) {
          guestCart[idx].quantity = Math.min(maxAllowed, guestCart[idx].quantity + 1);
        } else {
          guestCart.push({ productId, quantity: 1 });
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

  const totalPages = Math.max(1, Math.ceil(total / 20));

  return (
    <main>
      <h1>Product Catalogue</h1>

      <div className="controls-bar">
        <div className="search-wrapper">
          <input
            data-testid="search-input"
            type="text"
            placeholder="Search products by name or description..."
            value={q}
            onChange={e => {
              setQ(e.target.value);
              setPage(1);
            }}
          />
        </div>

        <select
          data-testid="category-filter"
          value={category}
          onChange={e => {
            setCategory(e.target.value);
            setPage(1);
          }}
        >
          <option value="">All Categories</option>
          {categories.map((c, i) => {
            const catName = typeof c === 'object' && c !== null ? (c.category || c.name || '') : String(c);
            return (
              <option key={catName || i} value={catName}>
                {catName}
              </option>
            );
          })}
        </select>

        <select
          data-testid="sort-select"
          value={sort}
          onChange={e => {
            setSort(e.target.value);
            setPage(1);
          }}
        >
          <option value="newest">Newest Arrivals</option>
          <option value="price_asc">Price: Low to High</option>
          <option value="price_desc">Price: High to Low</option>
          <option value="name">Alphabetical (A-Z)</option>
        </select>
      </div>

      {actionMessage && (
        <div style={{ background: '#ecfdf5', color: '#065f46', padding: '0.75rem 1.25rem', borderRadius: '10px', marginBottom: '1.5rem', fontWeight: 600 }}>
          {actionMessage}
        </div>
      )}

      {error && (
        <div data-testid="error-banner" className="error-banner">
          <span>{error}</span>
          <button data-testid="retry-btn" onClick={fetchProducts} className="btn-secondary btn-sm">
            Retry
          </button>
        </div>
      )}

      {loading ? (
        <div data-testid="loading-spinner" className="loading-spinner">
          Loading products…
        </div>
      ) : items.length === 0 ? (
        <div data-testid="empty-state" className="empty-state">
          <h3>No products found</h3>
          <p>Try refining your search terms or selecting a different category.</p>
        </div>
      ) : (
        <>
          <section className="products">
            {items.map(p => {
              const inStock = p.stock > 0;
              const isLowStock = p.stock > 0 && p.stock <= 5;

              return (
                <article data-testid="product-card" key={p.id} className="product-card">
                  <div>
                    <div className="product-thumbnail">
                      {p.thumbnail ? (
                        <img src={p.thumbnail} alt={p.name} />
                      ) : (
                        <span style={{ fontSize: '2.5rem', color: '#94a3b8' }}>📦</span>
                      )}
                      <span className="product-category-tag">{p.category}</span>
                    </div>

                    <h2 data-testid="product-name" className="product-name">
                      <Link to={`/products/${p.id}`}>{p.name}</Link>
                    </h2>

                    <div data-testid="product-price" className="product-price">
                      {formatPrice(p.price_cents)}
                    </div>

                    <div
                      data-testid="product-stock-label"
                      className={`product-stock-label ${!inStock ? 'stock-out' : isLowStock ? 'stock-low' : 'stock-in'}`}
                    >
                      {inStock ? (isLowStock ? `Only ${p.stock} left` : `${p.stock} in stock`) : 'Out of stock'}
                    </div>
                  </div>

                  <button
                    data-testid="add-to-cart-btn"
                    disabled={!inStock}
                    onClick={() => addToCart(p.id)}
                    className={!inStock ? 'btn-secondary' : ''}
                  >
                    {inStock ? 'Add to cart' : 'Out of stock'}
                  </button>
                </article>
              );
            })}
          </section>

          {totalPages > 1 && (
            <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', gap: '0.75rem', marginTop: '2.5rem' }}>
              <button
                disabled={page <= 1}
                onClick={() => setPage(p => Math.max(1, p - 1))}
                className="btn-secondary btn-sm"
              >
                Previous
              </button>
              <span style={{ fontWeight: 600, color: '#64748b', fontSize: '0.9rem' }}>
                Page {page} of {totalPages}
              </span>
              <button
                disabled={page >= totalPages}
                onClick={() => setPage(p => Math.min(totalPages, p + 1))}
                className="btn-secondary btn-sm"
              >
                Next
              </button>
            </div>
          )}
        </>
      )}
    </main>
  );
}
