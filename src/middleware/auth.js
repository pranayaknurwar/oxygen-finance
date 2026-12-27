const { getUserById } = require('../services/authService');
const { AppError } = require('../utils/errors');

/**
 * Attach authenticated user object if session exists.
 */
function attachUser(req, _res, next) {
  if (req.session && req.session.userId) {
    const user = getUserById(req.session.userId);
    if (user) {
      req.user = user;
    } else {
      // User deleted; clear stale session
      req.session.destroy(() => {});
    }
  }
  next();
}

/**
 * Require authentication for API routes (returns 401 JSON).
 */
function requireAuth(req, _res, next) {
  if (!req.user) {
    return next(new AppError('Authentication required. Please log in.', 401, 'UNAUTHORIZED'));
  }
  return next();
}

/**
 * Require authentication for protected HTML pages (redirects to login page).
 */
function requirePageAuth(req, res, next) {
  if (!req.user) {
    return res.redirect('/');
  }
  return next();
}

module.exports = {
  attachUser,
  requireAuth,
  requirePageAuth
};
