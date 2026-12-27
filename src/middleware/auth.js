const { getUserById } = require('../services/authService');
const { AppError } = require('../utils/errors');

function attachUser(req, _res, next) {
  if (req.session && req.session.userId) {
    const user = getUserById(req.session.userId);
    if (user) {
      req.user = user;
    } else {
      req.session.destroy(() => {});
    }
  }
  next();
}

function requireAuth(req, _res, next) {
  if (!req.user) {
    return next(new AppError('Authentication required. Please log in.', 401, 'UNAUTHORIZED'));
  }
  return next();
}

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
