const financeService = require('../services/financeService');
const { buildCsvString } = require('../services/csvService');
const { minorToDecimalString } = require('../utils/money');
const { isValidISODate, getMonthBounds } = require('../utils/dates');
const { AppError } = require('../utils/errors');

function parseAnalyticsFilters(query) {
  const now = new Date();
  const year = query.year ? Number.parseInt(query.year, 10) : now.getFullYear();
  if (!Number.isInteger(year) || year < 2000 || year > 2100) {
    throw new AppError('Year must be between 2000 and 2100.', 400, 'VALIDATION_ERROR');
  }

  let month = null;
  if (query.month && String(query.month).trim() !== '') {
    month = Number.parseInt(query.month, 10);
    if (!Number.isInteger(month) || month < 1 || month > 12) {
      throw new AppError('Month must be between 1 and 12.', 400, 'VALIDATION_ERROR');
    }
  }

  let startDate = null;
  let endDate = null;
  if (query.start_date && query.end_date) {
    if (!isValidISODate(query.start_date) || !isValidISODate(query.end_date)) {
      throw new AppError('Invalid date range format (expected YYYY-MM-DD).', 400, 'VALIDATION_ERROR');
    }
    if (query.start_date > query.end_date) {
      throw new AppError('Start date cannot be after end date.', 400, 'VALIDATION_ERROR');
    }
    startDate = query.start_date.trim();
    endDate = query.end_date.trim();
  }

  let categoryId = null;
  if (query.category_id && String(query.category_id).trim() !== '') {
    categoryId = Number.parseInt(query.category_id, 10);
    if (!Number.isInteger(categoryId) || categoryId <= 0) {
      throw new AppError('Invalid category ID.', 400, 'VALIDATION_ERROR');
    }
  }

  let type = null;
  if (query.type === 'income' || query.type === 'expense') {
    type = query.type;
  }

  return { year, month, startDate, endDate, categoryId, type };
}

async function getMonthly(req, res, next) {
  try {
    const filters = parseAnalyticsFilters(req.query);
    const data = await financeService.getMonthlyAnalytics(req.user.id, filters);
    return res.json({ success: true, ...data });
  } catch (err) {
    return next(err);
  }
}

async function getCategories(req, res, next) {
  try {
    const filters = parseAnalyticsFilters(req.query);
    const bounds = filters.month
      ? getMonthBounds(filters.year, filters.month)
      : { startDate: `${filters.year}-01-01`, endDate: `${filters.year}-12-31` };
    const startDate = filters.startDate || bounds.startDate;
    const endDate = filters.endDate || bounds.endDate;

    const data = await financeService.getCategoryAnalytics(req.user.id, {
      startDate,
      endDate,
      type: filters.type || 'expense'
    });
    return res.json({ success: true, ...data });
  } catch (err) {
    return next(err);
  }
}

async function exportAnalytics(req, res, next) {
  try {
    const filters = parseAnalyticsFilters(req.query);
    const data = await financeService.getMonthlyAnalytics(req.user.id, filters);

    const headers = ['Month', 'Income', 'Expenses', 'Net Savings', 'Transactions'];
    const rows = data.monthly.map((m) => [
      `${m.label} ${data.year}`,
      minorToDecimalString(m.income),
      minorToDecimalString(m.expense),
      minorToDecimalString(m.savings),
      m.count
    ]);

    const csv = buildCsvString(headers, rows, true);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="oxygen-analytics-${data.year}.csv"`
    );
    return res.send(csv);
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  getMonthly,
  getCategories,
  exportAnalytics
};
