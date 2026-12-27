const { getDb } = require('../database/db');
const { parseAmountToMinor } = require('../utils/money');
const { getMonthBounds } = require('../utils/dates');
const { getBudgetStatus } = require('../services/financeService');
const { AppError } = require('../utils/errors');

function listBudgets(req, res, next) {
  try {
    const db = getDb();
    const now = new Date();
    const month = Number.parseInt(req.query.month || String(now.getMonth() + 1), 10);
    const year = Number.parseInt(req.query.year || String(now.getFullYear()), 10);

    if (!Number.isInteger(month) || month < 1 || month > 12) {
      throw new AppError('Month must be between 1 and 12.', 400, 'VALIDATION_ERROR');
    }
    if (!Number.isInteger(year) || year < 2000 || year > 2100) {
      throw new AppError('Year must be between 2000 and 2100.', 400, 'VALIDATION_ERROR');
    }

    const { startDate, endDate } = getMonthBounds(year, month);

    const rows = db
      .prepare(
        `SELECT
           b.id,
           b.user_id,
           b.category_id,
           COALESCE(c.name, 'Overall Monthly Budget') AS category_name,
           COALESCE(c.icon, 'wallet') AS category_icon,
           b.amount AS budget_amount,
           b.month,
           b.year,
           b.created_at,
           b.updated_at,
           COALESCE((
             SELECT SUM(t.amount)
             FROM transactions t
             WHERE t.user_id = b.user_id
               AND t.type = 'expense'
               AND t.transaction_date BETWEEN ? AND ?
               AND (b.category_id IS NULL OR t.category_id = b.category_id)
           ), 0) AS spent_amount
         FROM budgets b
         LEFT JOIN categories c ON c.id = b.category_id
         WHERE b.user_id = ? AND b.month = ? AND b.year = ?
         ORDER BY b.category_id IS NOT NULL ASC, category_name ASC`
      )
      .all(startDate, endDate, req.user.id, month, year)
      .map((row) => ({
        ...row,
        remaining_amount: row.budget_amount - row.spent_amount,
        ...getBudgetStatus(row.spent_amount, row.budget_amount)
      }));

    const totalActualExpenses = db
      .prepare(
        `SELECT COALESCE(SUM(amount), 0) AS total
         FROM transactions
         WHERE user_id = ? AND type = 'expense' AND transaction_date BETWEEN ? AND ?`
      )
      .get(req.user.id, startDate, endDate).total;

    const overallBudget = rows.find((r) => r.category_id === null) || null;
    const categoryBudgets = rows.filter((r) => r.category_id !== null);
    const totalCategoryBudgets = categoryBudgets.reduce((sum, r) => sum + r.budget_amount, 0);

    const totalMonthlyBudget = overallBudget
      ? overallBudget.budget_amount
      : totalCategoryBudgets;

    const summaryState = getBudgetStatus(totalActualExpenses, totalMonthlyBudget);

    return res.json({
      success: true,
      period: { month, year, startDate, endDate },
      summary: {
        totalMonthlyBudget,
        totalCategoryBudgets,
        hasOverallBudget: Boolean(overallBudget),
        totalSpent: totalActualExpenses,
        remainingBudget: totalMonthlyBudget - totalActualExpenses,
        ...summaryState
      },
      data: rows
    });
  } catch (err) {
    return next(err);
  }
}

function createBudget(req, res, next) {
  try {
    const db = getDb();
    const amountMinor = parseAmountToMinor(req.body.amount);
    const month = Number.parseInt(req.body.month, 10);
    const year = Number.parseInt(req.body.year, 10);

    if (amountMinor === null || amountMinor <= 0) {
      throw new AppError('Budget amount must be a positive number.', 400, 'VALIDATION_ERROR');
    }
    if (!Number.isInteger(month) || month < 1 || month > 12) {
      throw new AppError('Month must be between 1 and 12.', 400, 'VALIDATION_ERROR');
    }
    if (!Number.isInteger(year) || year < 2000 || year > 2100) {
      throw new AppError('Year must be between 2000 and 2100.', 400, 'VALIDATION_ERROR');
    }

    let categoryId = null;
    if (
      req.body.category_id !== null &&
      req.body.category_id !== undefined &&
      String(req.body.category_id).trim() !== ''
    ) {
      categoryId = Number.parseInt(req.body.category_id, 10);
      if (!Number.isInteger(categoryId) || categoryId <= 0) {
        throw new AppError('Invalid category ID.', 400, 'VALIDATION_ERROR');
      }
      const cat = db
        .prepare("SELECT id FROM categories WHERE id = ? AND user_id = ? AND type = 'expense'")
        .get(categoryId, req.user.id);
      if (!cat) {
        throw new AppError('Budgets can only be assigned to your expense categories.', 400, 'INVALID_CATEGORY');
      }
    }

    // Check duplicates cleanly
    const existing = categoryId === null
      ? db
          .prepare('SELECT id FROM budgets WHERE user_id = ? AND category_id IS NULL AND month = ? AND year = ?')
          .get(req.user.id, month, year)
      : db
          .prepare('SELECT id FROM budgets WHERE user_id = ? AND category_id = ? AND month = ? AND year = ?')
          .get(req.user.id, categoryId, month, year);

    if (existing) {
      throw new AppError(
        categoryId === null
          ? 'An overall monthly budget already exists for this period. Edit it instead.'
          : 'A budget for this category and period already exists. Edit it instead.',
        409,
        'BUDGET_EXISTS'
      );
    }

    const info = db
      .prepare(
        `INSERT INTO budgets (user_id, category_id, amount, month, year)
         VALUES (?, ?, ?, ?, ?)`
      )
      .run(req.user.id, categoryId, amountMinor, month, year);

    return res.status(201).json({
      success: true,
      message: 'Budget created successfully.',
      data: { id: Number(info.lastInsertRowid), category_id: categoryId, amount: amountMinor, month, year }
    });
  } catch (err) {
    return next(err);
  }
}

function updateBudget(req, res, next) {
  try {
    const id = Number.parseInt(req.params.id, 10);
    if (!Number.isInteger(id) || id <= 0) {
      throw new AppError('Invalid budget ID.', 400, 'VALIDATION_ERROR');
    }

    const db = getDb();
    const existing = db
      .prepare('SELECT id, category_id, month, year FROM budgets WHERE id = ? AND user_id = ?')
      .get(id, req.user.id);
    if (!existing) {
      throw new AppError('Budget not found.', 404, 'NOT_FOUND');
    }

    const amountMinor = parseAmountToMinor(req.body.amount);
    if (amountMinor === null || amountMinor <= 0) {
      throw new AppError('Budget amount must be a positive number.', 400, 'VALIDATION_ERROR');
    }

    db.prepare(
      "UPDATE budgets SET amount = ?, updated_at = datetime('now') WHERE id = ? AND user_id = ?"
    ).run(amountMinor, id, req.user.id);

    return res.json({
      success: true,
      message: 'Budget updated successfully.',
      data: { id, amount: amountMinor, month: existing.month, year: existing.year }
    });
  } catch (err) {
    return next(err);
  }
}

function deleteBudget(req, res, next) {
  try {
    const id = Number.parseInt(req.params.id, 10);
    if (!Number.isInteger(id) || id <= 0) {
      throw new AppError('Invalid budget ID.', 400, 'VALIDATION_ERROR');
    }

    const db = getDb();
    const result = db
      .prepare('DELETE FROM budgets WHERE id = ? AND user_id = ?')
      .run(id, req.user.id);

    if (result.changes === 0) {
      throw new AppError('Budget not found.', 404, 'NOT_FOUND');
    }

    return res.json({
      success: true,
      message: 'Budget deleted successfully.'
    });
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  listBudgets,
  createBudget,
  updateBudget,
  deleteBudget
};
