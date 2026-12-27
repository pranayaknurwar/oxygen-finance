const { getUserById } = require('../services/authService');
const { AppError } = require('../utils/errors');

async function attachUser(req, _res, next) {
  try {
    if (req.session && req.session.userId) {
      const user = await getUserById(req.session.userId);
      if (user) {
        req.user = user;
      } else {
        req.session.destroy(() => {});
      }
    }
    return next();
  } catch (err) {
    return next(err);
  }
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
