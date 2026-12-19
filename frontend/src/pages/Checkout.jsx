import React, { useRef, useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { api } from '../api/client.js';
import { useAuth } from '../context/AuthContext.jsx';

export default function Checkout() {
  const { user, refreshCartCount } = useAuth();
  const navigate = useNavigate();

  const idempotencyKeyRef = useRef(crypto.randomUUID());
  const submittingRef = useRef(false);

  const [form, setForm] = useState({
    name: user?.name || '',
    email: user?.email || '',
    address: '',
    zip: '',
    card: '4242424242424242',
  });

  const [validationErrors, setValidationErrors] = useState({});
  const [generalError, setGeneralError] = useState('');
  const [busy, setBusy] = useState(false);
  const [completedOrder, setCompletedOrder] = useState(null);

  const handleChange = e => {
    const { name, value } = e.target;
    setForm(prev => ({ ...prev, [name]: value }));
    if (validationErrors[name]) {
      setValidationErrors(prev => ({ ...prev, [name]: '' }));
    }
    setGeneralError('');
  };

  const validate = () => {
    const errors = {};
    if (!form.name.trim()) {
      errors.name = 'Full name is required';
    }
    if (!form.email.trim() || !/^\S+@\S+\.\S+$/.test(form.email)) {
      errors.email = 'Valid email address is required';
    }
    if (!form.address.trim()) {
      errors.address = 'Street address is required';
    }
    if (!/^\d{5,10}$/.test(form.zip.trim())) {
      errors.zip = 'ZIP code must be 5 to 10 digits';
    }
    if (form.card !== '4242424242424242') {
      errors.card = 'Only test card 4242424242424242 is accepted';
    }
    return errors;
  };

  const handleSubmit = async e => {
    e.preventDefault();
    if (submittingRef.current) return;
    setGeneralError('');

    const errors = validate();
    if (Object.keys(errors).length > 0) {
      setValidationErrors(errors);
      setGeneralError('Please correct the errors in the form before submitting.');
      return;
    }

    submittingRef.current = true;
    setBusy(true);
    try {
      const response = await api('/api/orders', {
        method: 'POST',
        headers: {
          'Idempotency-Key': idempotencyKeyRef.current,
        },
        body: JSON.stringify({
          name: form.name.trim(),
          email: form.email.trim(),
          address: form.address.trim(),
          zip: form.zip.trim(),
        }),
      });

      await refreshCartCount();
      setCompletedOrder(response.order);
    } catch (err) {
      setGeneralError(err.message || 'Payment processing failed. Please try again.');
    } finally {
      submittingRef.current = false;
      setBusy(false);
    }
  };

  if (completedOrder) {
    return (
      <main>
        <div style={{ maxWidth: '580px', margin: '2rem auto', background: '#ffffff', border: '1px solid #e2e8f0', borderRadius: '16px', padding: '2.5rem', textAlign: 'center', boxShadow: '0 4px 6px -1px rgba(0,0,0,0.05)' }}>
          <div style={{ fontSize: '3.5rem', marginBottom: '1rem' }}>🎉</div>
          <h1>Order Confirmed!</h1>
          <p style={{ color: '#065f46', background: '#ecfdf5', padding: '0.65rem 1rem', borderRadius: '8px', fontWeight: 600, display: 'inline-block', marginBottom: '1.5rem' }}>
            Order #{completedOrder.id} successfully placed
          </p>
          <p style={{ color: '#64748b', marginBottom: '2rem' }}>
            Thank you for your purchase. A confirmation email has been dispatched.
          </p>
          <div style={{ display: 'flex', gap: '1rem', justifyContent: 'center' }}>
            <Link to={`/orders/${completedOrder.id}`} className="btn">
              View Order Details
            </Link>
            <Link to="/" className="btn btn-secondary">
              Continue Shopping
            </Link>
          </div>
        </div>
      </main>
    );
  }

  return (
    <main>
      <h1>Checkout</h1>

      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(320px, 600px)', gap: '2rem', justifyContent: 'center' }}>
        <form onSubmit={handleSubmit} className="checkout-form">
          {generalError && (
            <div data-testid="checkout-error-validation" className="error-banner">
              <span>{generalError}</span>
            </div>
          )}

          <div className="form-group">
            <label htmlFor="checkout-name">Full Name</label>
            <input
              id="checkout-name"
              data-testid="checkout-name"
              name="name"
              type="text"
              placeholder="Jane Doe"
              value={form.name}
              onChange={handleChange}
            />
            {validationErrors.name && (
              <span data-testid="checkout-error-name" style={{ color: '#ef4444', fontSize: '0.8rem' }}>
                {validationErrors.name}
              </span>
            )}
          </div>

          <div className="form-group">
            <label htmlFor="checkout-email">Email Address</label>
            <input
              id="checkout-email"
              data-testid="checkout-email"
              name="email"
              type="email"
              placeholder="jane@example.com"
              value={form.email}
              onChange={handleChange}
            />
            {validationErrors.email && (
              <span data-testid="checkout-error-email" style={{ color: '#ef4444', fontSize: '0.8rem' }}>
                {validationErrors.email}
              </span>
            )}
          </div>

          <div className="form-group">
            <label htmlFor="checkout-address">Shipping Address</label>
            <input
              id="checkout-address"
              data-testid="checkout-address"
              name="address"
              type="text"
              placeholder="123 Market St, Suite 400"
              value={form.address}
              onChange={handleChange}
            />
            {validationErrors.address && (
              <span data-testid="checkout-error-address" style={{ color: '#ef4444', fontSize: '0.8rem' }}>
                {validationErrors.address}
              </span>
            )}
          </div>

          <div className="form-group">
            <label htmlFor="checkout-zip">Postal / ZIP Code</label>
            <input
              id="checkout-zip"
              data-testid="checkout-zip"
              name="zip"
              type="text"
              placeholder="94103"
              value={form.zip}
              onChange={handleChange}
            />
            {validationErrors.zip && (
              <span data-testid="checkout-error-zip" style={{ color: '#ef4444', fontSize: '0.8rem' }}>
                {validationErrors.zip}
              </span>
            )}
          </div>

          <div className="form-group">
            <label htmlFor="checkout-card">
              Test Payment Card <span style={{ color: '#64748b', fontWeight: 400 }}>(Use: 4242424242424242)</span>
            </label>
            <input
              id="checkout-card"
              data-testid="checkout-card"
              name="card"
              type="text"
              value={form.card}
              onChange={handleChange}
            />
            {validationErrors.card && (
              <span data-testid="checkout-error-card" style={{ color: '#ef4444', fontSize: '0.8rem' }}>
                {validationErrors.card}
              </span>
            )}
          </div>

          <button
            data-testid="checkout-submit"
            type="submit"
            disabled={busy}
            style={{ width: '100%', marginTop: '1rem', padding: '0.85rem' }}
          >
            {busy ? 'Authorizing & Placing Order…' : 'Place Order'}
          </button>
        </form>
      </div>
    </main>
  );
}
