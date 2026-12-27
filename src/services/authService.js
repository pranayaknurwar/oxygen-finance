const bcrypt = require('bcrypt');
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

function getUserById(userId) {
  const db = getDb();
  const row = db
    .prepare(
      'SELECT id, name, email, currency, theme, date_format, created_at, updated_at FROM users WHERE id = ?'
    )
    .get(userId);
  return sanitizeUser(row);
}

async function registerUser({ name, email, password }) {
  const db = getDb();
  const normalizedEmail = email.trim().toLowerCase();

  const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(normalizedEmail);
  if (existing) {
    throw new AppError('An account with this email already exists.', 409, 'EMAIL_EXISTS');
  }

  const passwordHash = await bcrypt.hash(password, config.BCRYPT_ROUNDS);

  const createTx = db.transaction(() => {
    const info = db
      .prepare(
        `INSERT INTO users (name, email, password_hash, currency, theme, date_format)
         VALUES (?, ?, ?, 'INR', 'dark', 'YYYY-MM-DD')`
      )
      .run(name.trim(), normalizedEmail, passwordHash);

    const userId = Number(info.lastInsertRowid);
    seedDefaultCategories(db, userId);
    return userId;
  });

  const userId = createTx();
  return getUserById(userId);
}

async function authenticateUser({ email, password }) {
  const db = getDb();
  const normalizedEmail = email.trim().toLowerCase();

  const row = db
    .prepare(
      'SELECT id, name, email, password_hash, currency, theme, date_format, created_at, updated_at FROM users WHERE email = ?'
    )
    .get(normalizedEmail);

  if (!row) {
    // Timing mitigation with a dummy compare isn't strictly required here but prevents trivial enumeration gaps
    await bcrypt.compare(password, '$2b$10$CwTycUXWue0Thq9StjUM0uJ8uP2rI2qX8W0n9X0p3gE8d6hH9zZ2.');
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
