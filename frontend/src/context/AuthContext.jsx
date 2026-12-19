import React, { createContext, useContext, useEffect, useState, useCallback, useRef } from 'react';
import { api, setToken, refreshSession } from '../api/client.js';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [ready, setReady] = useState(false);
  const [cartCount, setCartCount] = useState(0);

  const userRef = useRef(user);
  const authEpochRef = useRef(0);
  const mergePromiseRef = useRef(null);

  useEffect(() => {
    userRef.current = user;
  }, [user]);

  const readGuestCount = () => {
    try {
      const guestCart = JSON.parse(localStorage.getItem('taskshop_guest_cart') || '[]');
      return guestCart.reduce((sum, item) => sum + item.quantity, 0) || 0;
    } catch {
      return 0;
    }
  };

  const refreshCartCount = useCallback(async () => {
    if (!userRef.current) {
      setCartCount(readGuestCount());
      return;
    }

    try {
      const data = await api('/api/cart');
      const count = data?.items?.reduce((sum, item) => sum + item.quantity, 0) || 0;
      setCartCount(count);
    } catch {
      setCartCount(0);
    }
  }, []);

  const awaitPendingMerge = useCallback(async () => {
    if (mergePromiseRef.current) {
      await mergePromiseRef.current;
    }
  }, []);

  // Merge guest cart into server cart after login or registration
  const mergeGuestCart = async epoch => {
    const run = (async () => {
      try {
        const guestItems = JSON.parse(localStorage.getItem('taskshop_guest_cart') || '[]');
        if (Array.isArray(guestItems) && guestItems.length > 0) {
          for (let i = 0; i < guestItems.length; i++) {
            if (authEpochRef.current !== epoch) return;
            const item = guestItems[i];
            try {
              await api('/api/cart/items', {
                method: 'POST',
                body: JSON.stringify({ productId: item.productId, quantity: item.quantity }),
              });
            } catch {}
          }
          if (authEpochRef.current === epoch) {
            localStorage.removeItem('taskshop_guest_cart');
          }
        }
      } catch {}
      if (authEpochRef.current === epoch) {
        await refreshCartCount();
      }
    })();

    mergePromiseRef.current = run;
    try {
      await run;
    } finally {
      if (mergePromiseRef.current === run) {
        mergePromiseRef.current = null;
      }
    }
  };

  useEffect(() => {
    let active = true;

    refreshSession()
      .then(session => {
        if (!active) return;
        if (session?.user) {
          setToken(session.accessToken);
          setUser(session.user);
          userRef.current = session.user;
          api('/api/cart')
            .then(cartData => {
              if (active) {
                const count = cartData?.items?.reduce((sum, item) => sum + item.quantity, 0) || 0;
                setCartCount(count);
              }
            })
            .catch(() => {});
        } else {
          setCartCount(readGuestCount());
        }
      })
      .catch(() => {
        if (active) {
          setCartCount(readGuestCount());
        }
      })
      .finally(() => {
        if (active) setReady(true);
      });

    return () => {
      active = false;
    };
  }, []);

  async function login(email, password) {
    const d = await api('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    });
    authEpochRef.current += 1;
    const epoch = authEpochRef.current;
    setToken(d.accessToken);
    setUser(d.user);
    userRef.current = d.user;
    await mergeGuestCart(epoch);
    return d.user;
  }

  async function register(name, email, password) {
    const d = await api('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({ name, email, password }),
    });
    authEpochRef.current += 1;
    const epoch = authEpochRef.current;
    setToken(d.accessToken);
    setUser(d.user);
    userRef.current = d.user;
    await mergeGuestCart(epoch);
    return d.user;
  }

  async function logout() {
    authEpochRef.current += 1;
    try {
      await api('/api/auth/logout', { method: 'POST' });
    } catch {}
    setToken(null);
    setUser(null);
    userRef.current = null;
    setCartCount(readGuestCount());
  }

  return (
    <AuthContext.Provider
      value={{
        user,
        ready,
        login,
        register,
        logout,
        cartCount,
        refreshCartCount,
        awaitPendingMerge,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export const useAuth = () => useContext(AuthContext);
