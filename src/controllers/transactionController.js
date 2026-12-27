const { getDb } = require('../database/db');
const { parseAmountToMinor } = require('../utils/money');
const { isValidISODate } = require('../utils/dates');
const { AppError } = require('../utils/errors');

function escapeLike(str) {
  return String(str).replace(/[\\%_]/g, '\\$&');
}

function parsePositiveInt(val) {
  const n = Number.parseInt(val, 10);
  return Number.isInteger(n) && n > 0 ? n : null;
}

function listTransactions(req, res, next) {
  try {
    const db = getDb();
    const userId = req.user.id;

    const where = ['t.user_id = ?'];
    const params = [userId];

    const type = String(req.query.type || '').trim().toLowerCase();
    if (type === 'income' || type === 'expense') {
      where.push('t.type = ?');
      params.push(type);
    }

    if (req.query.category_id) {
      const catId = parsePositiveInt(req.query.category_id);
      if (!catId) {
        throw new AppError('Invalid category filter.', 400, 'VALIDATION_ERROR');
      }
      where.push('t.category_id = ?');
      params.push(catId);
    }

    if (req.query.start_date) {
      if (!isValidISODate(req.query.start_date)) {
        throw new AppError('Invalid start_date format (expected YYYY-MM-DD).', 400, 'VALIDATION_ERROR');
      }
      where.push('t.transaction_date >= ?');
      params.push(req.query.start_date.trim());
    }

    if (req.query.end_date) {
      if (!isValidISODate(req.query.end_date)) {
        throw new AppError('Invalid end_date format (expected YYYY-MM-DD).', 400, 'VALIDATION_ERROR');
      }
      where.push('t.transaction_date <= ?');
      params.push(req.query.end_date.trim());
    }

    if (req.query.min_amount !== undefined && String(req.query.min_amount).trim() !== '') {
      const minMinor = parseAmountToMinor(req.query.min_amount);
      if (minMinor === null || minMinor < 0) {
        throw new AppError('Invalid min_amount value.', 400, 'VALIDATION_ERROR');
      }
      where.push('t.amount >= ?');
      params.push(minMinor);
    }

    if (req.query.max_amount !== undefined && String(req.query.max_amount).trim() !== '') {
      const maxMinor = parseAmountToMinor(req.query.max_amount);
      if (maxMinor === null || maxMinor < 0) {
        throw new AppError('Invalid max_amount value.', 400, 'VALIDATION_ERROR');
      }
      where.push('t.amount <= ?');
      params.push(maxMinor);
    }

    if (req.query.search && String(req.query.search).trim()) {
      const q = `%${escapeLike(String(req.query.search).trim())}%`;
      where.push("(t.title LIKE ? ESCAPE '\\' OR t.description LIKE ? ESCAPE '\\' OR t.notes LIKE ? ESCAPE '\\')");
      params.push(q, q, q);
    }

    const sortMap = {
      newest: 't.transaction_date DESC, t.id DESC',
      oldest: 't.transaction_date ASC, t.id ASC',
      highest: 't.amount DESC, t.transaction_date DESC',
      lowest: 't.amount ASC, t.transaction_date DESC'
    };
    const sortKey = String(req.query.sort || 'newest').toLowerCase();
    const orderBy = sortMap[sortKey] || sortMap.newest;

    const page = Math.max(1, Number.parseInt(req.query.page || '1', 10) || 1);
    const limit = Math.min(100, Math.max(1, Number.parseInt(req.query.limit || '15', 10) || 15));
    const offset = (page - 1) * limit;

    const whereSql = where.join(' AND ');

    const stats = db
      .prepare(
        `SELECT
           COUNT(*) AS total,
           COALESCE(SUM(CASE WHEN t.type = 'income' THEN t.amount ELSE 0 END), 0) AS filtered_income,
           COALESCE(SUM(CASE WHEN t.type = 'expense' THEN t.amount ELSE 0 END), 0) AS filtered_expense
         FROM transactions t
         WHERE ${whereSql}`
      )
      .get(...params);

    const rows = db
      .prepare(
        `SELECT
           t.id, t.user_id, t.title, t.amount, t.type, t.category_id,
           COALESCE(c.name, 'Uncategorized') AS category_name,
           COALESCE(c.icon, 'tag') AS category_icon,
           t.transaction_date, t.description, t.notes, t.created_at, t.updated_at
         FROM transactions t
         LEFT JOIN categories c ON c.id = t.category_id
         WHERE ${whereSql}
         ORDER BY ${orderBy}
         LIMIT ? OFFSET ?`
      )
      .all(...params, limit, offset);

    return res.json({
      success: true,
      data: rows,
      summary: {
        filteredIncome: stats.filtered_income,
        filteredExpense: stats.filtered_expense,
        filteredNet: stats.filtered_income - stats.filtered_expense
      },
      pagination: {
        page,
        limit,
        total: stats.total,
        totalPages: Math.max(1, Math.ceil(stats.total / limit))
      }
    });
  } catch (err) {
    return next(err);
  }
}

function getTransaction(req, res, next) {
  try {
    const id = parsePositiveInt(req.params.id);
    if (!id) throw new AppError('Invalid transaction ID.', 400, 'VALIDATION_ERROR');

    const db = getDb();
    const row = db
      .prepare(
        `SELECT
           t.id, t.user_id, t.title, t.amount, t.type, t.category_id,
           COALESCE(c.name, 'Uncategorized') AS category_name,
           COALESCE(c.icon, 'tag') AS category_icon,
           t.transaction_date, t.description, t.notes, t.created_at, t.updated_at
         FROM transactions t
         LEFT JOIN categories c ON c.id = t.category_id
         WHERE t.id = ? AND t.user_id = ?`
      )
      .get(id, req.user.id);

    if (!row) {
      throw new AppError('Transaction not found.', 404, 'NOT_FOUND');
    }

    return res.json({ success: true, data: row });
  } catch (err) {
    return next(err);
  }
}

function validateTransactionBody(db, userId, body) {
  const title = String(body.title || '').trim();
  const type = String(body.type || '').trim().toLowerCase();
  const txDate = String(body.transaction_date || '').trim();
  const description = String(body.description || '').trim();
  const notes = String(body.notes || '').trim();
  const amountMinor = parseAmountToMinor(body.amount);

  if (!title || title.length > 140) {
    throw new AppError('Title is required and must be at most 140 characters.', 400, 'VALIDATION_ERROR');
  }
  if (type !== 'income' && type !== 'expense') {
    throw new AppError('Transaction type must be "income" or "expense".', 400, 'VALIDATION_ERROR');
  }
  if (amountMinor === null || amountMinor <= 0) {
    throw new AppError('Amount must be a positive number with up to 2 decimal places.', 400, 'VALIDATION_ERROR');
  }
  if (!isValidISODate(txDate)) {
    throw new AppError('Please provide a valid transaction date (YYYY-MM-DD).', 400, 'VALIDATION_ERROR');
  }
  if (description.length > 500) {
    throw new AppError('Description must be at most 500 characters.', 400, 'VALIDATION_ERROR');
  }
  if (notes.length > 500) {
    throw new AppError('Notes must be at most 500 characters.', 400, 'VALIDATION_ERROR');
  }

  let categoryId = null;
  if (body.category_id !== null && body.category_id !== undefined && String(body.category_id).trim() !== '') {
    categoryId = parsePositiveInt(body.category_id);
    if (!categoryId) {
      throw new AppError('Invalid category ID.', 400, 'VALIDATION_ERROR');
    }
    const category = db
      .prepare('SELECT id, type FROM categories WHERE id = ? AND user_id = ?')
      .get(categoryId, userId);
    if (!category) {
      throw new AppError('Selected category does not exist.', 400, 'INVALID_CATEGORY');
    }
    if (category.type !== type) {
      throw new AppError(`Selected category is not a valid ${type} category.`, 400, 'CATEGORY_TYPE_MISMATCH');
    }
  } else {
    const otherCat = db
      .prepare("SELECT id FROM categories WHERE user_id = ? AND type = ? AND LOWER(name) = 'other'")
      .get(userId, type);
    categoryId = otherCat ? otherCat.id : null;
  }

  return { title, type, amountMinor, categoryId, txDate, description, notes };
}

function createTransaction(req, res, next) {
  try {
    const db = getDb();
    const valid = validateTransactionBody(db, req.user.id, req.body);

    const info = db
      .prepare(
        `INSERT INTO transactions
           (user_id, title, amount, type, category_id, transaction_date, description, notes)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        req.user.id,
        valid.title,
        valid.amountMinor,
        valid.type,
        valid.categoryId,
        valid.txDate,
        valid.description,
        valid.notes
      );

    const created = db
      .prepare(
        `SELECT
           t.id, t.user_id, t.title, t.amount, t.type, t.category_id,
           COALESCE(c.name, 'Uncategorized') AS category_name,
           COALESCE(c.icon, 'tag') AS category_icon,
           t.transaction_date, t.description, t.notes, t.created_at, t.updated_at
         FROM transactions t
         LEFT JOIN categories c ON c.id = t.category_id
         WHERE t.id = ? AND t.user_id = ?`
      )
      .get(Number(info.lastInsertRowid), req.user.id);

    return res.status(201).json({
      success: true,
      message: 'Transaction added successfully.',
      data: created
    });
  } catch (err) {
    return next(err);
  }
}

function updateTransaction(req, res, next) {
  try {
    const id = parsePositiveInt(req.params.id);
    if (!id) throw new AppError('Invalid transaction ID.', 400, 'VALIDATION_ERROR');

    const db = getDb();
    const existing = db
      .prepare('SELECT id FROM transactions WHERE id = ? AND user_id = ?')
      .get(id, req.user.id);

    if (!existing) {
      throw new AppError('Transaction not found.', 404, 'NOT_FOUND');
    }

    const valid = validateTransactionBody(db, req.user.id, req.body);

    db.prepare(
      `UPDATE transactions
       SET title = ?, amount = ?, type = ?, category_id = ?, transaction_date = ?,
           description = ?, notes = ?, updated_at = datetime('now')
       WHERE id = ? AND user_id = ?`
    ).run(
      valid.title,
      valid.amountMinor,
      valid.type,
      valid.categoryId,
      valid.txDate,
      valid.description,
      valid.notes,
      id,
      req.user.id
    );

    const updated = db
      .prepare(
        `SELECT
           t.id, t.user_id, t.title, t.amount, t.type, t.category_id,
           COALESCE(c.name, 'Uncategorized') AS category_name,
           COALESCE(c.icon, 'tag') AS category_icon,
           t.transaction_date, t.description, t.notes, t.created_at, t.updated_at
         FROM transactions t
         LEFT JOIN categories c ON c.id = t.category_id
         WHERE t.id = ? AND t.user_id = ?`
      )
      .get(id, req.user.id);

    return res.json({
      success: true,
      message: 'Transaction updated successfully.',
      data: updated
    });
  } catch (err) {
    return next(err);
  }
}

function deleteTransaction(req, res, next) {
  try {
    const id = parsePositiveInt(req.params.id);
    if (!id) throw new AppError('Invalid transaction ID.', 400, 'VALIDATION_ERROR');

    const db = getDb();
    const result = db
      .prepare('DELETE FROM transactions WHERE id = ? AND user_id = ?')
      .run(id, req.user.id);

    if (result.changes === 0) {
      throw new AppError('Transaction not found.', 404, 'NOT_FOUND');
    }

    return res.json({
      success: true,
      message: 'Transaction deleted successfully.'
    });
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  listTransactions,
  getTransaction,
  createTransaction,
  updateTransaction,
  deleteTransaction
};
