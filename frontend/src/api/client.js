const base = import.meta.env.VITE_API_URL || 'http://localhost:5000';

let token = null;

export const setToken = t => {
  token = t;
};

export const getToken = () => token;

let activeRefresh = null;

export async function refreshSession() {
  if (activeRefresh) return activeRefresh;

  activeRefresh = (async () => {
    try {
      const res = await fetch(base + '/api/auth/refresh', {
        method: 'POST',
        credentials: 'include',
      });
      if (res.ok) {
        const data = await res.json();
        token = data.accessToken || null;
        return { accessToken: token, user: data.user || null };
      } else {
        token = null;
        return null;
      }
    } catch {
      token = null;
      return null;
    } finally {
      activeRefresh = null;
    }
  })();

  return activeRefresh;
}

async function doRefreshToken() {
  const session = await refreshSession();
  return session?.accessToken || null;
}

export async function api(path, options = {}) {
  const isFormData = typeof FormData !== 'undefined' && options.body instanceof FormData;
  const headers = { ...(options.headers || {}) };

  if (!isFormData && !headers['content-type'] && options.body) {
    headers['content-type'] = 'application/json';
  }

  if (token && !headers.Authorization) {
    headers.Authorization = `Bearer ${token}`;
  }

  let res;
  try {
    res = await fetch(base + path, {
      ...options,
      headers,
      credentials: 'include',
    });
  } catch (err) {
    throw new Error(err.message || 'Network request failed');
  }

  // Silent refresh on 401
  if (res.status === 401 && path !== '/api/auth/refresh' && path !== '/api/auth/login') {
    const newToken = await doRefreshToken();
    if (newToken) {
      headers.Authorization = `Bearer ${newToken}`;
      try {
        res = await fetch(base + path, {
          ...options,
          headers,
          credentials: 'include',
        });
      } catch (err) {
        throw new Error(err.message || 'Network request failed after token refresh');
      }
    }
  }

  if (res.status === 204) {
    return null;
  }

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const errorMsg = data?.error?.message || data?.message || `Request failed with status ${res.status}`;
    const error = new Error(errorMsg);
    error.status = res.status;
    error.code = data?.error?.code;
    error.details = data?.error?.details;
    throw error;
  }

  return data;
}
