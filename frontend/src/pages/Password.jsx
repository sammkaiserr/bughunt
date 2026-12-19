import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api/client.js';

export function Forgot() {
  const [email, setEmail] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async e => {
    e.preventDefault();
    if (!email) return;

    setBusy(true);
    setError('');
    try {
      await api('/api/auth/forgot', {
        method: 'POST',
        body: JSON.stringify({ email: email.trim() }),
      });
      setSubmitted(true);
    } catch (err) {
      setError(err.message || 'Request failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <main>
      <div className="auth-container">
        <div className="auth-header">
          <h1>Reset Password</h1>
          <p>Enter your email to receive password reset instructions</p>
        </div>

        {error && (
          <div className="error-banner" style={{ marginBottom: '1.25rem' }}>
            <span>{error}</span>
          </div>
        )}

        {submitted ? (
          <div style={{ textAlign: 'center', background: '#ecfdf5', padding: '1.5rem', borderRadius: '12px', color: '#065f46' }}>
            <p style={{ fontWeight: 600, marginBottom: '0.5rem' }}>Request Processed</p>
            <p style={{ fontSize: '0.9rem' }}>
              If an account with that email exists, reset instructions have been sent. (In test mode, inspect email stub logs).
            </p>
            <div style={{ marginTop: '1.25rem' }}>
              <Link to="/reset" className="btn btn-sm">
                Enter Reset Token
              </Link>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit}>
            <div className="form-group">
              <label htmlFor="forgot-email">Email Address</label>
              <input
                id="forgot-email"
                type="email"
                placeholder="user@shop.test"
                value={email}
                onChange={e => setEmail(e.target.value)}
                required
              />
            </div>

            <button type="submit" disabled={busy} style={{ width: '100%', marginTop: '0.75rem', padding: '0.8rem' }}>
              {busy ? 'Sending…' : 'Send Reset Instructions'}
            </button>
          </form>
        )}

        <div style={{ marginTop: '1.5rem', textAlign: 'center', fontSize: '0.9rem' }}>
          <Link to="/login" style={{ color: '#2563eb', textDecoration: 'none', fontWeight: 600 }}>
            ← Back to Login
          </Link>
        </div>
      </div>
    </main>
  );
}

export function Reset() {
  const [token, setTokenVal] = useState('');
  const [password, setPassword] = useState('');
  const [success, setSuccess] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async e => {
    e.preventDefault();
    const trimmedToken = token.trim();
    if (!trimmedToken || password.length < 8) {
      setError('Please provide a valid token and password of at least 8 characters.');
      return;
    }

    setBusy(true);
    setError('');
    try {
      await api('/api/auth/reset', {
        method: 'POST',
        body: JSON.stringify({ token: trimmedToken, password }),
      });
      setSuccess(true);
    } catch (err) {
      setError(err.message || 'Password reset failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <main>
      <div className="auth-container">
        <div className="auth-header">
          <h1>Choose New Password</h1>
          <p>Enter the one-time reset token and your new password</p>
        </div>

        {error && (
          <div className="error-banner" style={{ marginBottom: '1.25rem' }}>
            <span>{error}</span>
          </div>
        )}

        {success ? (
          <div style={{ textAlign: 'center', background: '#ecfdf5', padding: '1.5rem', borderRadius: '12px', color: '#065f46' }}>
            <p style={{ fontWeight: 600, marginBottom: '0.5rem' }}>Password Reset Complete!</p>
            <p style={{ fontSize: '0.9rem', marginBottom: '1.25rem' }}>
              You may now log in with your updated password.
            </p>
            <Link to="/login" className="btn">
              Proceed to Login
            </Link>
          </div>
        ) : (
          <form onSubmit={handleSubmit}>
            <div className="form-group">
              <label htmlFor="reset-token">One-Time Reset Token</label>
              <input
                id="reset-token"
                type="text"
                placeholder="Paste 64-character token"
                value={token}
                onChange={e => setTokenVal(e.target.value)}
                required
              />
            </div>

            <div className="form-group">
              <label htmlFor="reset-password">New Password (8+ characters)</label>
              <input
                id="reset-password"
                type="password"
                placeholder="••••••••"
                value={password}
                onChange={e => setPassword(e.target.value)}
                required
                minLength={8}
              />
            </div>

            <button type="submit" disabled={busy} style={{ width: '100%', marginTop: '0.75rem', padding: '0.8rem' }}>
              {busy ? 'Updating Password…' : 'Update Password'}
            </button>
          </form>
        )}

        <div style={{ marginTop: '1.5rem', textAlign: 'center', fontSize: '0.9rem' }}>
          <Link to="/login" style={{ color: '#2563eb', textDecoration: 'none', fontWeight: 600 }}>
            ← Back to Login
          </Link>
        </div>
      </div>
    </main>
  );
}
