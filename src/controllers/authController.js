const config = require('../config/env');
const authService = require('../services/authService');
const { ensureCsrfToken } = require('../middleware/csrf');
const { AppError } = require('../utils/errors');

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function regenerateAndLogin(req, user) {
  return new Promise((resolve, reject) => {
    req.session.regenerate((err) => {
      if (err) return reject(err);
      req.session.userId = user.id;
      const csrfToken = ensureCsrfToken(req);
      req.session.save((saveErr) => {
        if (saveErr) return reject(saveErr);
        resolve(csrfToken);
      });
    });
  });
}

function getCsrf(req, res) {
  const token = ensureCsrfToken(req);
  return res.json({ success: true, csrfToken: token });
}

async function register(req, res, next) {
  try {
    const name = String(req.body.name || '').trim();
    const email = String(req.body.email || '').trim().toLowerCase();
    const password = String(req.body.password || '');

    if (!name || name.length < 2 || name.length > 80) {
      throw new AppError('Full name must be between 2 and 80 characters.', 400, 'VALIDATION_ERROR');
    }
    if (!EMAIL_REGEX.test(email) || email.length > 150) {
      throw new AppError('Please provide a valid email address.', 400, 'VALIDATION_ERROR');
    }
    if (password.length < 8 || password.length > 128) {
      throw new AppError('Password must be between 8 and 128 characters.', 400, 'VALIDATION_ERROR');
    }
    if (!/[A-Za-z]/.test(password) || !/\d/.test(password)) {
      throw new AppError('Password must contain at least one letter and one number.', 400, 'VALIDATION_ERROR');
    }

    const user = await authService.registerUser({ name, email, password });
    const csrfToken = await regenerateAndLogin(req, user);

    return res.status(201).json({
      success: true,
      message: 'Account created successfully.',
      user,
      csrfToken
    });
  } catch (err) {
    return next(err);
  }
}

async function login(req, res, next) {
  try {
    const email = String(req.body.email || '').trim().toLowerCase();
    const password = String(req.body.password || '');

    if (!EMAIL_REGEX.test(email)) {
      throw new AppError('Please enter a valid email address.', 400, 'VALIDATION_ERROR');
    }
    if (!password) {
      throw new AppError('Password is required.', 400, 'VALIDATION_ERROR');
    }

    const user = await authService.authenticateUser({ email, password });
    const csrfToken = await regenerateAndLogin(req, user);

    return res.json({
      success: true,
      message: 'Logged in successfully.',
      user,
      csrfToken
    });
  } catch (err) {
    return next(err);
  }
}

function logout(req, res, next) {
  req.session.destroy((err) => {
    if (err) return next(err);
    res.clearCookie('oxygen.sid', {
      httpOnly: true,
      sameSite: 'lax',
      secure: config.IS_PRODUCTION,
      path: '/'
    });
    return res.json({ success: true, message: 'Logged out successfully.' });
  });
}

function me(req, res) {
  const csrfToken = ensureCsrfToken(req);
  if (!req.user) {
    return res.status(401).json({
      success: false,
      error: 'Not authenticated.',
      code: 'UNAUTHORIZED',
      csrfToken
    });
  }
  return res.json({
    success: true,
    user: req.user,
    csrfToken
  });
}

module.exports = {
  getCsrf,
  register,
  login,
  logout,
  me
};
