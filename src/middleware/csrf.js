const crypto = require('crypto');
const { AppError } = require('../utils/errors');

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

function ensureCsrfToken(req) {
  if (!req.session) return null;
  if (!req.session.csrfToken) {
    req.session.csrfToken = crypto.randomBytes(24).toString('hex');
  }
  return req.session.csrfToken;
}

/**
 * Synchronizer-token CSRF protection for state-changing API routes.
 * Clients receive the token via GET /api/auth/csrf or GET /api/auth/me and pass it in X-CSRF-Token.
 */
function csrfProtection(req, _res, next) {
  if (SAFE_METHODS.has(req.method)) {
    return next();
  }

  // Only enforce token match when session already holds a token
  // or when the request is authenticated via session cookie.
  const sessionToken = req.session && req.session.csrfToken;
  if (!req.user && !sessionToken) {
    return next();
  }

  const provided = req.get('X-CSRF-Token') || req.get('x-csrf-token');
  if (!sessionToken || !provided) {
    return next(new AppError('Invalid or missing CSRF token. Please refresh the page.', 403, 'CSRF_INVALID'));
  }

  const expectedBuf = Buffer.from(sessionToken, 'utf8');
  const providedBuf = Buffer.from(String(provided), 'utf8');

  if (expectedBuf.length !== providedBuf.length || !crypto.timingSafeEqual(expectedBuf, providedBuf)) {
    return next(new AppError('Invalid CSRF token. Please refresh the page.', 403, 'CSRF_INVALID'));
  }

  return next();
}

module.exports = {
  ensureCsrfToken,
  csrfProtection
};
