const bcrypt = require('bcryptjs');
const config = require('../config/env');
const { getDb } = require('../database/db');
const { seedDefaultCategories } = require('../database/seed');
const { AppError } = require('../utils/errors');

function sanitizeUser(row) {
  if (!row) return null;
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    currency: row.currency,
    theme: row.theme,
    date_format: row.date_format || 'YYYY-MM-DD',
    created_at: row.created_at,
    updated_at: row.updated_at
  };
}

async function getUserById(userId) {
  const db = getDb();
  const row = await db.get(
    'SELECT id, name, email, currency, theme, date_format, created_at, updated_at FROM users WHERE id = ?',
    [userId]
  );
  return sanitizeUser(row);
}

async function registerUser({ name, email, password }) {
  const db = getDb();
  const normalizedEmail = email.trim().toLowerCase();

  const existing = await db.get('SELECT id FROM users WHERE LOWER(email) = ?', [normalizedEmail]);
  if (existing) {
    throw new AppError('An account with this email already exists.', 409, 'EMAIL_EXISTS');
  }

  const passwordHash = await bcrypt.hash(password, config.BCRYPT_ROUNDS);

  let info;
  try {
    info = await db.run(
      `INSERT INTO users (name, email, password_hash, currency, theme, date_format)
       VALUES (?, ?, ?, 'INR', 'dark', 'YYYY-MM-DD')`,
      [name.trim(), normalizedEmail, passwordHash]
    );
  } catch (err) {
    if (err && /UNIQUE constraint/i.test(err.message || '')) {
      throw new AppError('An account with this email already exists.', 409, 'EMAIL_EXISTS');
    }
    throw err;
  }

  const userId = Number(info.lastInsertRowid);
  await seedDefaultCategories(db, userId);
  return getUserById(userId);
}

async function authenticateUser({ email, password }) {
  const db = getDb();
  const normalizedEmail = email.trim().toLowerCase();

  const row = await db.get(
    'SELECT id, name, email, password_hash, currency, theme, date_format, created_at, updated_at FROM users WHERE LOWER(email) = ?',
    [normalizedEmail]
  );

  if (!row) {
    if (config.IS_VERCEL && !config.IS_REMOTE_DB) {
      console.warn(
        '[OXYGEN][AUTH] Login lookup missed on Vercel ephemeral /tmp SQLite. ' +
        'Configure TURSO_DATABASE_URL and TURSO_AUTH_TOKEN for persistent user accounts.'
      );
    }
    await bcrypt.compare(password, '$2a$10$CwTycUXWue0Thq9StjUM0uJ8uP2rI2qX8W0n9X0p3gE8d6hH9zZ2.');
    throw new AppError('Invalid email or password.', 401, 'INVALID_CREDENTIALS');
  }

  const matches = await bcrypt.compare(password, row.password_hash);
  if (!matches) {
    throw new AppError('Invalid email or password.', 401, 'INVALID_CREDENTIALS');
  }

  return sanitizeUser(row);
}

module.exports = {
  sanitizeUser,
  getUserById,
  registerUser,
  authenticateUser
};
