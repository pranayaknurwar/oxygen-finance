const bcrypt = require('bcrypt');
const config = require('../config/env');
const { getDb } = require('../database/db');
const { getUserById } = require('../services/authService');
const { isValidCurrency, SUPPORTED_CURRENCIES } = require('../utils/money');
const { isValidDateFormat, SUPPORTED_DATE_FORMATS } = require('../utils/dates');
const { AppError } = require('../utils/errors');

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

const DISPLAY_DATE_FORMATS = ['YYYY-MM-DD', 'DD/MM/YYYY', 'MM/DD/YYYY'];

function getSettings(req, res) {
  return res.json({
    success: true,
    user: req.user,
    options: {
      currencies: Object.values(SUPPORTED_CURRENCIES),
      dateFormats: DISPLAY_DATE_FORMATS
    }
  });
}

async function updateSettings(req, res, next) {
  try {
    const db = getDb();
    const userId = req.user.id;
    const current = db
      .prepare('SELECT id, name, email, password_hash, currency, theme, date_format FROM users WHERE id = ?')
      .get(userId);

    if (!current) throw new AppError('User not found.', 404, 'NOT_FOUND');

    const updates = [];
    const params = [];

    if (req.body.name !== undefined) {
      const name = String(req.body.name).trim();
      if (!name || name.length < 2 || name.length > 80) {
        throw new AppError('Name must be between 2 and 80 characters.', 400, 'VALIDATION_ERROR');
      }
      updates.push('name = ?');
      params.push(name);
    }

    if (req.body.email !== undefined) {
      const email = String(req.body.email).trim().toLowerCase();
      if (email !== current.email.toLowerCase()) {
        if (!EMAIL_REGEX.test(email) || email.length > 150) {
          throw new AppError('Please enter a valid email address.', 400, 'VALIDATION_ERROR');
        }
        // Verification safeguard: require current password to change email
        const currentPassword = String(req.body.current_password || '');
        if (!currentPassword) {
          throw new AppError('Current password is required to change your email address.', 400, 'PASSWORD_REQUIRED');
        }
        const ok = await bcrypt.compare(currentPassword, current.password_hash);
        if (!ok) {
          throw new AppError('Current password is incorrect.', 401, 'INVALID_CREDENTIALS');
        }
        const dup = db
          .prepare('SELECT id FROM users WHERE LOWER(email) = LOWER(?) AND id != ?')
          .get(email, userId);
        if (dup) {
          throw new AppError('That email address is already registered to another account.', 409, 'EMAIL_EXISTS');
        }
        updates.push('email = ?');
        params.push(email);
      }
    }

    if (req.body.currency !== undefined) {
      const currency = String(req.body.currency).trim().toUpperCase();
      if (!isValidCurrency(currency)) {
        throw new AppError('Unsupported currency selected.', 400, 'VALIDATION_ERROR');
      }
      updates.push('currency = ?');
      params.push(currency);
    }

    if (req.body.theme !== undefined) {
      const theme = String(req.body.theme).trim().toLowerCase();
      if (theme !== 'dark' && theme !== 'light') {
        throw new AppError('Theme must be "dark" or "light".', 400, 'VALIDATION_ERROR');
      }
      updates.push('theme = ?');
      params.push(theme);
    }

    if (req.body.date_format !== undefined) {
      const fmt = String(req.body.date_format).trim();
      if (!DISPLAY_DATE_FORMATS.includes(fmt)) {
        throw new AppError('Unsupported date format selected.', 400, 'VALIDATION_ERROR');
      }
      updates.push('date_format = ?');
      params.push(fmt);
    }

    if (req.body.new_password) {
      const currentPassword = String(req.body.current_password || '');
      const newPassword = String(req.body.new_password || '');
      if (!currentPassword) {
        throw new AppError('Current password is required to set a new password.', 400, 'PASSWORD_REQUIRED');
      }
      const ok = await bcrypt.compare(currentPassword, current.password_hash);
      if (!ok) {
        throw new AppError('Current password is incorrect.', 401, 'INVALID_CREDENTIALS');
      }
      if (newPassword.length < 8 || newPassword.length > 128) {
        throw new AppError('New password must be between 8 and 128 characters.', 400, 'VALIDATION_ERROR');
      }
      if (!/[A-Za-z]/.test(newPassword) || !/\d/.test(newPassword)) {
        throw new AppError('New password must contain at least one letter and one number.', 400, 'VALIDATION_ERROR');
      }
      const newHash = await bcrypt.hash(newPassword, config.BCRYPT_ROUNDS);
      updates.push('password_hash = ?');
      params.push(newHash);
    }

    if (updates.length > 0) {
      updates.push("updated_at = datetime('now')");
      params.push(userId);
      db.prepare(`UPDATE users SET ${updates.join(', ')} WHERE id = ?`).run(...params);
    }

    const updatedUser = getUserById(userId);
    return res.json({
      success: true,
      message: 'Settings updated successfully.',
      user: updatedUser
    });
  } catch (err) {
    return next(err);
  }
}

async function deleteAccount(req, res, next) {
  try {
    const db = getDb();
    const userId = req.user.id;
    const password = String(req.body.password || '');
    const confirmation = String(req.body.confirmation || '').trim();

    if (confirmation !== 'DELETE') {
      throw new AppError('Please type DELETE to confirm permanent account deletion.', 400, 'VALIDATION_ERROR');
    }
    if (!password) {
      throw new AppError('Please enter your password to delete your account.', 400, 'PASSWORD_REQUIRED');
    }

    const row = db.prepare('SELECT password_hash FROM users WHERE id = ?').get(userId);
    if (!row) throw new AppError('User not found.', 404, 'NOT_FOUND');

    const ok = await bcrypt.compare(password, row.password_hash);
    if (!ok) {
      throw new AppError('Password is incorrect.', 401, 'INVALID_CREDENTIALS');
    }

    db.prepare('DELETE FROM users WHERE id = ?').run(userId);

    req.session.destroy(() => {
      res.clearCookie('oxygen.sid', { httpOnly: true, sameSite: 'lax', path: '/' });
      return res.json({
        success: true,
        message: 'Your account and all associated financial records have been permanently deleted.'
      });
    });
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  getSettings,
  updateSettings,
  deleteAccount
};
