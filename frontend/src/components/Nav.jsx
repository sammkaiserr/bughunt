import React from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';

export default function Nav() {
  const { user, logout, cartCount } = useAuth();
  const navigate = useNavigate();

  const handleLogout = async () => {
    await logout();
    navigate('/');
  };

  return (
    <nav className="navbar">
      <Link to="/" className="nav-brand">
        <span>TaskShop</span>
        <span className="nav-brand-badge">PRO</span>
      </Link>

      <div className="nav-links">
        <Link to="/" className="nav-link">
          Catalogue
        </Link>

        <Link data-testid="nav-cart-badge" to="/cart" className="nav-link">
          <span>Cart</span>
          <span className="cart-badge-pill">{cartCount}</span>
        </Link>

        {user ? (
          <>
            <Link to="/orders" className="nav-link">
              Orders
            </Link>

            {user.role === 'admin' && (
              <Link to="/admin" className="nav-link">
                <span>Admin</span>
                <span className="role-pill">Admin</span>
              </Link>
            )}

            <div className="user-badge">
              <span>{user.name || user.email}</span>
            </div>

            <button data-testid="nav-logout" onClick={handleLogout} className="btn-nav-logout">
              Logout
            </button>
          </>
        ) : (
          <>
            <Link data-testid="nav-login" to="/login" className="nav-link">
              Login
            </Link>
            <Link to="/register" className="btn btn-sm">
              Sign Up
            </Link>
          </>
        )}
      </div>
    </nav>
  );
}
