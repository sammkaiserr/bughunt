import React, { useState } from 'react';
import { useAuth } from '../context/AuthContext.jsx';
import { useNavigate, Link } from 'react-router-dom';

export default function Login() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const { login } = useAuth();
  const navigate = useNavigate();

  const handleSubmit = async e => {
    e.preventDefault();
    if (!email || !password) {
      setError('Please provide both email and password.');
      return;
    }

    setBusy(true);
    setError('');
    try {
      await login(email, password);
      navigate('/');
    } catch (err) {
      setError(err.message || 'Login failed');
    } finally {
      setBusy(false);
    }
  };

  const fillTestAccount = (testEmail, testPw) => {
    setEmail(testEmail);
    setPassword(testPw);
    setError('');
  };

  return (
    <main>
      <div className="auth-container">
        <div className="auth-header">
          <h1>Welcome Back</h1>
          <p>Log in to access your cart, orders, and account</p>
        </div>

        {error && (
          <div data-testid="error-banner" className="error-banner" style={{ marginBottom: '1.25rem' }}>
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit}>
          <div className="form-group">
            <label htmlFor="login-email">Email Address</label>
            <input
              id="login-email"
              data-testid="login-email"
              type="email"
              placeholder="user@shop.test"
              value={email}
              onChange={e => setEmail(e.target.value)}
              required
            />
          </div>

          <div className="form-group">
            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '0.4rem' }}>
              <label htmlFor="login-password" style={{ margin: 0 }}>Password</label>
              <Link to="/forgot" style={{ fontSize: '0.8rem', color: '#2563eb', textDecoration: 'none' }}>
                Forgot?
              </Link>
            </div>
            <input
              id="login-password"
              data-testid="login-password"
              type="password"
              placeholder="••••••••"
              value={password}
              onChange={e => setPassword(e.target.value)}
              required
            />
          </div>

          <button
            data-testid="login-submit"
            type="submit"
            disabled={busy}
            style={{ width: '100%', marginTop: '0.75rem', padding: '0.8rem' }}
          >
            {busy ? 'Logging in…' : 'Log In'}
          </button>
        </form>

        <div style={{ marginTop: '1.5rem', textAlign: 'center', fontSize: '0.9rem', color: '#64748b' }}>
          Don't have an account?{' '}
          <Link to="/register" style={{ color: '#2563eb', fontWeight: 600, textDecoration: 'none' }}>
            Sign up
          </Link>
        </div>

        <div className="auth-demo-pill">
          <strong style={{ color: '#0f172a' }}>Demo Quick-Fill:</strong>
          <div style={{ marginTop: '0.5rem', display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
            <button
              type="button"
              className="btn-secondary btn-sm"
              onClick={() => fillTestAccount('admin@shop.test', 'Password123!')}
            >
              Admin Account
            </button>
            <button
              type="button"
              className="btn-secondary btn-sm"
              onClick={() => fillTestAccount('user1@shop.test', 'Password123!')}
            >
              Customer Account
            </button>
          </div>
        </div>
      </div>
    </main>
  );
}
