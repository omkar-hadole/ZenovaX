const API_URL = import.meta.env.VITE_API_URL;

let _csrfToken = null;

export const setCsrfToken = (token) => {
  _csrfToken = token;
};

export const getCsrfToken = () => {
  return _csrfToken;
};

let refreshInFlight = null;
let sessionVersion = 0;

async function refreshSession() {
  try {
    const response = await fetch(`${API_URL}/auth/refresh`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(_csrfToken && { 'X-CSRF-Token': _csrfToken }),
      },
      credentials: 'include',
    });
    if (!response.ok) throw new Error('Session expired');
    const data = await response.json();
    if (data.csrfToken) _csrfToken = data.csrfToken;
    sessionVersion++;
  } catch (error) {
    if (authFailureHandler) {
      authFailureHandler();
    } else {
      localStorage.removeItem('user');
      window.location.href = '/auth';
    }
    throw error;
  } finally {
    refreshInFlight = null;
  }
}

export const login = async (email, password, rememberMe = false) => {
  const response = await fetch(`${API_URL}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password, rememberMe }),
    credentials: 'include',
  });

  const data = await response.json();

  if (!response.ok) {
    const error = new Error(data.error || 'Login failed');
    Object.assign(error, data);
    throw error;
  }

  if (data.csrfToken) {
    _csrfToken = data.csrfToken;
  }

  return data;
};

export const register = async (name, email, password) => {
  const response = await fetch(`${API_URL}/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, email, password }),
    credentials: 'include',
  });

  const data = await response.json();

  if (!response.ok) {
    const error = new Error(data.error || 'Registration failed');
    Object.assign(error, data);
    throw error;
  }

  return data;
};

export const logout = async () => {
  try {
    const csrfToken = _csrfToken;
    const headers = {};
    if (csrfToken) {
      headers['X-CSRF-Token'] = csrfToken;
    }
    const response = await fetch(`${API_URL}/auth/logout`, {
      method: 'POST',
      headers,
      credentials: 'include',
    });
    const data = await response.json();
    localStorage.removeItem('user');
    return data;
  } catch (error) {
    localStorage.removeItem('user');
    throw error;
  }
};

let authFailureHandler = null;

export const registerAuthFailureHandler = (handler) => {
  authFailureHandler = handler;
};

export const apiCall = async (endpoint, methodOrOptions = {}, bodyData = null) => {
  let options = {};

  if (typeof methodOrOptions === 'string') {
    options = { method: methodOrOptions };
    if (bodyData) {
      options.body = bodyData;
    }
  } else {
    options = methodOrOptions || {};
  }

  const isFormData = options.body instanceof FormData;

  const headers = {
    ...options.headers,
  };

  if (!isFormData && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json';
  }

  const method = (options.method || 'GET').toUpperCase();
  if (_csrfToken && ['POST', 'PUT', 'DELETE', 'PATCH'].includes(method)) {
    headers['X-CSRF-Token'] = _csrfToken;
  }

  let body = options.body;
  if (body && !isFormData && typeof body !== 'string') {
    body = JSON.stringify(body);
  }

  const sentVersion = sessionVersion;
  const send = () => fetch(`${API_URL}${endpoint}`, {
    ...options,
    headers,
    body,
    credentials: 'include',
  });
  let response = await send();
  if (response.status === 401 && endpoint !== '/auth/refresh') {
    // A request sent before another refresh can receive its 401 after that refresh finishes.
    if (sentVersion === sessionVersion) {
      refreshInFlight ??= refreshSession();
      await refreshInFlight;
    }
    if (_csrfToken && ['POST', 'PUT', 'DELETE', 'PATCH'].includes(method)) {
      headers['X-CSRF-Token'] = _csrfToken;
    }
    response = await send();
  }

  const data = await response.json();

  if (!response.ok) {
    const error = new Error(data.error || 'Request failed');
    Object.assign(error, data);
    throw error;
  }

  return data;
};
