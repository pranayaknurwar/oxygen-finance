const { getDb } = require('../database/db');
const { AppError } = require('../utils/errors');

const ALLOWED_ICONS = new Set([
  'utensils', 'shopping-bag', 'car', 'film', 'zap', 'heart-pulse', 'graduation-cap',
  'plane', 'home', 'tag', 'briefcase', 'laptop', 'building-2', 'trending-up', 'gift',
  'coins', 'coffee', 'smartphone', 'wifi', 'shield', 'music', 'dumbbell', 'book',
  'wallet', 'credit-card', 'piggy-bank', 'landmark', 'award', 'wrench', 'sparkles'
]);

function listCategories(req, res, next) {
  try {
    const db = getDb();
    const type = String(req.query.type || '').trim().toLowerCase();

    let rows;
    if (type === 'income' || type === 'expense') {
      rows = db
        .prepare(
          `SELECT c.id, c.name, c.type, c.icon, c.created_at,
                  (SELECT COUNT(*) FROM transactions t WHERE t.category_id = c.id AND t.user_id = c.user_id) AS transaction_count
           FROM categories c
           WHERE c.user_id = ? AND c.type = ?
           ORDER BY c.name ASC`
        )
        .all(req.user.id, type);
    } else {
      rows = db
        .prepare(
          `SELECT c.id, c.name, c.type, c.icon, c.created_at,
                  (SELECT COUNT(*) FROM transactions t WHERE t.category_id = c.id AND t.user_id = c.user_id) AS transaction_count
           FROM categories c
           WHERE c.user_id = ?
           ORDER BY c.type ASC, c.name ASC`
        )
        .all(req.user.id);
    }

    return res.json({ success: true, data: rows });
  } catch (err) {
    return next(err);
  }
}

function createCategory(req, res, next) {
  try {
    const db = getDb();
    const name = String(req.body.name || '').trim();
    const type = String(req.body.type || '').trim().toLowerCase();
    const icon = String(req.body.icon || 'tag').trim().toLowerCase();

    if (!name || name.length > 50) {
      throw new AppError('Category name is required and must be at most 50 characters.', 400, 'VALIDATION_ERROR');
    }
    if (type !== 'income' && type !== 'expense') {
      throw new AppError('Category type must be "income" or "expense".', 400, 'VALIDATION_ERROR');
    }
    const safeIcon = ALLOWED_ICONS.has(icon) ? icon : type === 'income' ? 'coins' : 'tag';

    const dup = db
      .prepare('SELECT id FROM categories WHERE user_id = ? AND LOWER(name) = LOWER(?) AND type = ?')
      .get(req.user.id, name, type);
    if (dup) {
      throw new AppError('A category with this name and type already exists.', 409, 'CATEGORY_EXISTS');
    }

    const info = db
      .prepare('INSERT INTO categories (user_id, name, type, icon) VALUES (?, ?, ?, ?)')
      .run(req.user.id, name, type, safeIcon);

    const created = db
      .prepare('SELECT id, name, type, icon, created_at, 0 AS transaction_count FROM categories WHERE id = ?')
      .get(Number(info.lastInsertRowid));

    return res.status(201).json({
      success: true,
      message: 'Category created successfully.',
      data: created
    });
  } catch (err) {
    return next(err);
  }
}

function updateCategory(req, res, next) {
  try {
    const id = Number.parseInt(req.params.id, 10);
    if (!Number.isInteger(id) || id <= 0) {
      throw new AppError('Invalid category ID.', 400, 'VALIDATION_ERROR');
    }

    const db = getDb();
    const existing = db
      .prepare('SELECT id, name, type, icon FROM categories WHERE id = ? AND user_id = ?')
      .get(id, req.user.id);
    if (!existing) {
      throw new AppError('Category not found.', 404, 'NOT_FOUND');
    }

    const name = req.body.name !== undefined ? String(req.body.name).trim() : existing.name;
    const iconRaw = req.body.icon !== undefined ? String(req.body.icon).trim().toLowerCase() : existing.icon;

    if (!name || name.length > 50) {
      throw new AppError('Category name must be between 1 and 50 characters.', 400, 'VALIDATION_ERROR');
    }

    const dup = db
      .prepare(
        'SELECT id FROM categories WHERE user_id = ? AND LOWER(name) = LOWER(?) AND type = ? AND id != ?'
      )
      .get(req.user.id, name, existing.type, id);
    if (dup) {
      throw new AppError('Another category with this name already exists.', 409, 'CATEGORY_EXISTS');
    }

    const safeIcon = ALLOWED_ICONS.has(iconRaw) ? iconRaw : existing.icon;

    db.prepare('UPDATE categories SET name = ?, icon = ? WHERE id = ? AND user_id = ?').run(
      name,
      safeIcon,
      id,
      req.user.id
    );

    const updated = db
      .prepare(
        `SELECT c.id, c.name, c.type, c.icon, c.created_at,
                (SELECT COUNT(*) FROM transactions t WHERE t.category_id = c.id AND t.user_id = c.user_id) AS transaction_count
         FROM categories c WHERE c.id = ?`
      )
      .get(id);

    return res.json({
      success: true,
      message: 'Category updated successfully.',
      data: updated
    });
  } catch (err) {
    return next(err);
  }
}

function deleteCategory(req, res, next) {
  try {
    const id = Number.parseInt(req.params.id, 10);
    if (!Number.isInteger(id) || id <= 0) {
      throw new AppError('Invalid category ID.', 400, 'VALIDATION_ERROR');
    }

    const db = getDb();
    const existing = db
      .prepare('SELECT id, name FROM categories WHERE id = ? AND user_id = ?')
      .get(id, req.user.id);
    if (!existing) {
      throw new AppError('Category not found.', 404, 'NOT_FOUND');
    }

    const usageCount = db
      .prepare('SELECT COUNT(*) AS count FROM transactions WHERE category_id = ? AND user_id = ?')
      .get(id, req.user.id).count;
    if (usageCount > 0) {
      throw new AppError(
        `Cannot delete "${existing.name}" because it is assigned to ${usageCount} transaction${usageCount === 1 ? '' : 's'}. Reassign those transactions first.`,
        409,
        'CATEGORY_IN_USE'
      );
    }

    const budgetCount = db
      .prepare('SELECT COUNT(*) AS count FROM budgets WHERE category_id = ? AND user_id = ?')
      .get(id, req.user.id).count;
    if (budgetCount > 0) {
      throw new AppError(
        `Cannot delete "${existing.name}" because it has ${budgetCount} active budget${budgetCount === 1 ? '' : 's'}. Delete the budget first.`,
        409,
        'CATEGORY_IN_USE'
      );
    }

    db.prepare('DELETE FROM categories WHERE id = ? AND user_id = ?').run(id, req.user.id);

    return res.json({
      success: true,
      message: 'Category deleted successfully.'
    });
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  ALLOWED_ICONS: Array.from(ALLOWED_ICONS),
  listCategories,
  createCategory,
  updateCategory,
  deleteCategory
};
