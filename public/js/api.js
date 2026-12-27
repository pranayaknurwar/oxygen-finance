/* OXYGEN API Client with automatic CSRF token management */
(function (window) {
  'use strict';

  let csrfToken = null;

  function setCsrfToken(token) {
    if (token) csrfToken = token;
  }

  function getCsrfToken() {
    return csrfToken;
  }

  async function ensureCsrf() {
    if (csrfToken) return csrfToken;
    try {
      const res = await fetch('/api/auth/csrf', {
        method: 'GET',
        credentials: 'same-origin'
      });
      if (res.ok) {
        const data = await res.json();
        csrfToken = data.csrfToken || null;
      }
    } catch (_) {
      // ignore
    }
    return csrfToken;
  }

  async function request(url, options = {}) {
    const method = (options.method || 'GET').toUpperCase();
    const isMutating = !['GET', 'HEAD', 'OPTIONS'].includes(method);
    const headers = Object.assign({}, options.headers || {});

    const isFormData = options.body instanceof FormData;
    if (!isFormData && options.body && !headers['Content-Type']) {
      headers['Content-Type'] = 'application/json';
    }

    if (isMutating) {
      await ensureCsrf();
      if (csrfToken) {
        headers['X-CSRF-Token'] = csrfToken;
      }
    }

    const fetchOpts = {
      method,
      headers,
      credentials: 'same-origin',
      body: isFormData
        ? options.body
        : options.body !== undefined
          ? JSON.stringify(options.body)
          : undefined
    };

    const res = await fetch(url, fetchOpts);
    const contentType = res.headers.get('content-type') || '';
    let data = null;

    if (contentType.includes('application/json')) {
      data = await res.json();
    } else {
      data = { success: res.ok, raw: await res.text() };
    }

    if (data && data.csrfToken) {
      csrfToken = data.csrfToken;
    }

    if (!res.ok) {
      if (res.status === 401 && !options.skipAuthRedirect) {
        window.location.href = '/';
      }
      const err = new Error((data && data.error) || `Request failed (${res.status})`);
      err.status = res.status;
      err.code = data && data.code;
      err.details = data && data.details;
      throw err;
    }

    return data;
  }

  const api = {
    setCsrfToken,
    getCsrfToken,
    ensureCsrf,
    request,
    get: (url, opts) => request(url, Object.assign({}, opts, { method: 'GET' })),
    post: (url, body, opts) => request(url, Object.assign({}, opts, { method: 'POST', body })),
    put: (url, body, opts) => request(url, Object.assign({}, opts, { method: 'PUT', body })),
    del: (url, body, opts) => request(url, Object.assign({}, opts, { method: 'DELETE', body })),
    upload: (url, formData, opts) =>
      request(url, Object.assign({}, opts, { method: 'POST', body: formData })),
    downloadUrl: (url) => {
      window.location.href = url;
    }
  };

  window.OxygenAPI = api;
})(window);
