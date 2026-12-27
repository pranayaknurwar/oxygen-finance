const { getDb } = require('../database/db');
const { getMonthBounds, getDaysBetweenInclusive } = require('../utils/dates');

function getBudgetStatus(spentMinor, budgetMinor) {
  if (budgetMinor <= 0) return { utilizationPct: 0, status: 'none' };
  const pct = Math.round((spentMinor / budgetMinor) * 1000) / 10;
  let status = 'safe';
  if (pct >= 100) status = 'exceeded';
  else if (pct >= 80) status = 'warning';
  return { utilizationPct: pct, status };
}

function getMonthLabels() {
  return ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
}

/**
 * Compute dashboard summary cards, recent transactions, budget progress, and real insights.
 */
function getDashboardSummary(userId, startDate, endDate) {
  const db = getDb();

  // Overall all-time net balance
  const allTime = db
    .prepare(
      `SELECT
         COALESCE(SUM(CASE WHEN type = 'income' THEN amount ELSE 0 END), 0) AS total_income,
         COALESCE(SUM(CASE WHEN type = 'expense' THEN amount ELSE 0 END), 0) AS total_expense
       FROM transactions
       WHERE user_id = ?`
    )
    .get(userId);

  const totalBalance = allTime.total_income - allTime.total_expense;

  // Period income & expense
  const periodTotals = db
    .prepare(
      `SELECT
         COALESCE(SUM(CASE WHEN type = 'income' THEN amount ELSE 0 END), 0) AS income,
         COALESCE(SUM(CASE WHEN type = 'expense' THEN amount ELSE 0 END), 0) AS expense,
         COUNT(*) AS count
       FROM transactions
       WHERE user_id = ? AND transaction_date BETWEEN ? AND ?`
    )
    .get(userId, startDate, endDate);

  const netSavings = periodTotals.income - periodTotals.expense;
  const savingsRate =
    periodTotals.income > 0
      ? Math.round((netSavings / periodTotals.income) * 1000) / 10
      : 0;

  // Monthly budget progress for the month of endDate (or current month if all_time)
  const refDate =
    endDate === '2100-12-31' ? new Date() : new Date(`${endDate}T00:00:00`);
  const budgetYear = refDate.getFullYear();
  const budgetMonth = refDate.getMonth() + 1;
  const monthBounds = getMonthBounds(budgetYear, budgetMonth);

  const overallBudgetRow = db
    .prepare(
      `SELECT id, amount FROM budgets
       WHERE user_id = ? AND category_id IS NULL AND month = ? AND year = ?`
    )
    .get(userId, budgetMonth, budgetYear);

  const categoryBudgetSum = db
    .prepare(
      `SELECT COALESCE(SUM(amount), 0) AS total
       FROM budgets
       WHERE user_id = ? AND category_id IS NOT NULL AND month = ? AND year = ?`
    )
    .get(userId, budgetMonth, budgetYear).total;

  const monthExpense = db
    .prepare(
      `SELECT COALESCE(SUM(amount), 0) AS total
       FROM transactions
       WHERE user_id = ? AND type = 'expense' AND transaction_date BETWEEN ? AND ?`
    )
    .get(userId, monthBounds.startDate, monthBounds.endDate).total;

  const activeBudgetAmount = overallBudgetRow
    ? overallBudgetRow.amount
    : categoryBudgetSum;

  const budgetState = getBudgetStatus(monthExpense, activeBudgetAmount);

  // Category budgets for alerts / progress list
  const categoryBudgets = db
    .prepare(
      `SELECT
         b.id,
         b.category_id,
         c.name AS category_name,
         c.icon AS category_icon,
         b.amount AS budget_amount,
         COALESCE((
           SELECT SUM(t.amount)
           FROM transactions t
           WHERE t.user_id = b.user_id
             AND t.category_id = b.category_id
             AND t.type = 'expense'
             AND t.transaction_date BETWEEN ? AND ?
         ), 0) AS spent_amount
       FROM budgets b
       JOIN categories c ON c.id = b.category_id
       WHERE b.user_id = ? AND b.month = ? AND b.year = ? AND b.category_id IS NOT NULL
       ORDER BY b.amount DESC`
    )
    .all(monthBounds.startDate, monthBounds.endDate, userId, budgetMonth, budgetYear)
    .map((row) => ({
      ...row,
      remaining_amount: row.budget_amount - row.spent_amount,
      ...getBudgetStatus(row.spent_amount, row.budget_amount)
    }));

  // Recent transactions within selected period
  const recentTransactions = db
    .prepare(
      `SELECT
         t.id, t.title, t.amount, t.type, t.category_id,
         COALESCE(c.name, 'Uncategorized') AS category_name,
         COALESCE(c.icon, 'tag') AS category_icon,
         t.transaction_date, t.description, t.notes, t.created_at
       FROM transactions t
       LEFT JOIN categories c ON c.id = t.category_id
       WHERE t.user_id = ? AND t.transaction_date BETWEEN ? AND ?
       ORDER BY t.transaction_date DESC, t.id DESC
       LIMIT 8`
    )
    .all(userId, startDate, endDate);

  // Top spending category in period
  const topCategory = db
    .prepare(
      `SELECT
         COALESCE(c.name, 'Uncategorized') AS name,
         COALESCE(c.icon, 'tag') AS icon,
         SUM(t.amount) AS total
       FROM transactions t
       LEFT JOIN categories c ON c.id = t.category_id
       WHERE t.user_id = ? AND t.type = 'expense' AND t.transaction_date BETWEEN ? AND ?
       GROUP BY t.category_id
       ORDER BY total DESC
       LIMIT 1`
    )
    .get(userId, startDate, endDate);

  // Real data-driven spending insights
  const insights = [];
  if (periodTotals.count === 0) {
    insights.push({
      level: 'info',
      title: 'No transactions in this period',
      message: 'Add a transaction or import a CSV file to start seeing live financial insights.'
    });
  } else {
    if (topCategory && periodTotals.expense > 0) {
      const share = Math.round((topCategory.total / periodTotals.expense) * 100);
      insights.push({
        level: share >= 45 ? 'warning' : 'info',
        title: `Top category: ${topCategory.name}`,
        message: `${topCategory.name} accounts for ${share}% of your expenses in the selected period.`
      });
    }

    if (periodTotals.income > 0) {
      if (netSavings > 0) {
        insights.push({
          level: 'success',
          title: `Positive savings rate (${savingsRate}%)`,
          message: 'You are spending less than you earn during this period.'
        });
      } else if (netSavings < 0) {
        insights.push({
          level: 'danger',
          title: 'Expenses exceed income',
          message: 'Your outflows are currently higher than your inflows for this period.'
        });
      }
    }

    const days = getDaysBetweenInclusive(
      startDate === '1900-01-01' ? monthBounds.startDate : startDate,
      endDate === '2100-12-31' ? monthBounds.endDate : endDate
    );
    const avgDaily = Math.round(periodTotals.expense / days);
    insights.push({
      level: 'info',
      title: 'Average daily spend',
      message: `Computed across ${days} day${days === 1 ? '' : 's'} in the active period.`,
      amount: avgDaily
    });
  }

  if (activeBudgetAmount > 0 && budgetState.status !== 'safe') {
    insights.push({
      level: budgetState.status === 'exceeded' ? 'danger' : 'warning',
      title:
        budgetState.status === 'exceeded'
          ? 'Monthly budget exceeded'
          : 'Approaching monthly budget limit',
      message: `You have used ${budgetState.utilizationPct}% of your budget for ${getMonthLabels()[budgetMonth - 1]} ${budgetYear}.`
    });
  }

  return {
    range: { startDate, endDate },
    cards: {
      totalBalance,
      totalIncome: periodTotals.income,
      totalExpenses: periodTotals.expense,
      monthlySavings: netSavings,
      savingsRate,
      transactionCount: periodTotals.count
    },
    budgetProgress: {
      month: budgetMonth,
      year: budgetYear,
      monthLabel: getMonthLabels()[budgetMonth - 1],
      budgetAmount: activeBudgetAmount,
      spentAmount: monthExpense,
      remainingAmount: activeBudgetAmount - monthExpense,
      ...budgetState,
      categories: categoryBudgets.slice(0, 5)
    },
    topCategory: topCategory || null,
    recentTransactions,
    insights
  };
}

/**
 * Return notifications derived strictly from real database state (budget warnings/exceeded + recent imports).
 */
function getRealNotifications(userId) {
  const db = getDb();
  const now = new Date();
  const month = now.getMonth() + 1;
  const year = now.getFullYear();
  const { startDate, endDate } = getMonthBounds(year, month);
  const notifications = [];

  const budgets = db
    .prepare(
      `SELECT
         b.id,
         b.category_id,
         COALESCE(c.name, 'Overall Monthly Budget') AS label,
         b.amount AS budget_amount,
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
       WHERE b.user_id = ? AND b.month = ? AND b.year = ?`
    )
    .all(startDate, endDate, userId, month, year);

  for (const b of budgets) {
    const status = getBudgetStatus(b.spent_amount, b.budget_amount);
    if (status.status === 'exceeded') {
      notifications.push({
        id: `budget-${b.id}`,
        level: 'danger',
        title: `${b.label} exceeded`,
        message: `${status.utilizationPct}% utilized this month.`,
        link: '/budgets.html'
      });
    } else if (status.status === 'warning') {
      notifications.push({
        id: `budget-${b.id}`,
        level: 'warning',
        title: `${b.label} nearing limit`,
        message: `${status.utilizationPct}% utilized this month.`,
        link: '/budgets.html'
      });
    }
  }

  const recentImports = db
    .prepare(
      `SELECT id, filename, imported_rows, failed_rows, status, created_at
       FROM import_history
       WHERE user_id = ?
       ORDER BY created_at DESC, id DESC
       LIMIT 3`
    )
    .all(userId);

  for (const imp of recentImports) {
    notifications.push({
      id: `import-${imp.id}`,
      level: imp.status === 'failed' ? 'danger' : imp.failed_rows > 0 ? 'warning' : 'success',
      title: `CSV Import: ${imp.filename}`,
      message: `${imp.imported_rows} imported${imp.failed_rows > 0 ? `, ${imp.failed_rows} failed` : ''}.`,
      link: '/import-export.html'
    });
  }

  return notifications;
}

/**
 * Compute chart series for Dashboard: Income vs Expense, trend line, and category breakdown.
 */
function getDashboardCharts(userId, startDate, endDate) {
  const db = getDb();
  const isAllTime = startDate === '1900-01-01' && endDate === '2100-12-31';
  const days = isAllTime ? 365 : getDaysBetweenInclusive(startDate, endDate);

  // If range <= 62 days, group trend by day; otherwise group by YYYY-MM month
  const groupByMonth = isAllTime || days > 62;

  let trendRows;
  if (groupByMonth) {
    trendRows = db
      .prepare(
        `SELECT
           strftime('%Y-%m', transaction_date) AS bucket,
           COALESCE(SUM(CASE WHEN type = 'income' THEN amount ELSE 0 END), 0) AS income,
           COALESCE(SUM(CASE WHEN type = 'expense' THEN amount ELSE 0 END), 0) AS expense
         FROM transactions
         WHERE user_id = ? AND transaction_date BETWEEN ? AND ?
         GROUP BY bucket
         ORDER BY bucket ASC`
      )
      .all(userId, startDate, endDate);
  } else {
    trendRows = db
      .prepare(
        `SELECT
           transaction_date AS bucket,
           COALESCE(SUM(CASE WHEN type = 'income' THEN amount ELSE 0 END), 0) AS income,
           COALESCE(SUM(CASE WHEN type = 'expense' THEN amount ELSE 0 END), 0) AS expense
         FROM transactions
         WHERE user_id = ? AND transaction_date BETWEEN ? AND ?
         GROUP BY bucket
         ORDER BY bucket ASC`
      )
      .all(userId, startDate, endDate);
  }

  const categoryRows = db
    .prepare(
      `SELECT
         COALESCE(c.name, 'Uncategorized') AS name,
         COALESCE(c.icon, 'tag') AS icon,
         SUM(t.amount) AS total,
         COUNT(*) AS count
       FROM transactions t
       LEFT JOIN categories c ON c.id = t.category_id
       WHERE t.user_id = ? AND t.type = 'expense' AND t.transaction_date BETWEEN ? AND ?
       GROUP BY t.category_id
       ORDER BY total DESC`
    )
    .all(userId, startDate, endDate);

  const incomeVsExpenseTotals = db
    .prepare(
      `SELECT
         COALESCE(SUM(CASE WHEN type = 'income' THEN amount ELSE 0 END), 0) AS income,
         COALESCE(SUM(CASE WHEN type = 'expense' THEN amount ELSE 0 END), 0) AS expense
       FROM transactions
       WHERE user_id = ? AND transaction_date BETWEEN ? AND ?`
    )
    .get(userId, startDate, endDate);

  return {
    granularity: groupByMonth ? 'month' : 'day',
    trend: trendRows,
    categories: categoryRows,
    totals: incomeVsExpenseTotals
  };
}

/**
 * Full monthly analytics report for a given year (or custom date range / category / type filter).
 */
function getMonthlyAnalytics(userId, { year, month = null, startDate = null, endDate = null, categoryId = null, type = null }) {
  const db = getDb();
  const labels = getMonthLabels();

  const effectiveYear = Number.isInteger(year) ? year : new Date().getFullYear();
  const rangeStart = startDate || (month ? getMonthBounds(effectiveYear, month).startDate : `${effectiveYear}-01-01`);
  const rangeEnd = endDate || (month ? getMonthBounds(effectiveYear, month).endDate : `${effectiveYear}-12-31`);

  const whereClauses = ['t.user_id = ?', 't.transaction_date BETWEEN ? AND ?'];
  const params = [userId, rangeStart, rangeEnd];

  if (categoryId) {
    whereClauses.push('t.category_id = ?');
    params.push(categoryId);
  }
  if (type === 'income' || type === 'expense') {
    whereClauses.push('t.type = ?');
    params.push(type);
  }

  const whereSql = whereClauses.join(' AND ');

  const monthlyDbRows = db
    .prepare(
      `SELECT
         CAST(strftime('%m', t.transaction_date) AS INTEGER) AS m,
         COALESCE(SUM(CASE WHEN t.type = 'income' THEN t.amount ELSE 0 END), 0) AS income,
         COALESCE(SUM(CASE WHEN t.type = 'expense' THEN t.amount ELSE 0 END), 0) AS expense,
         COUNT(*) AS count
       FROM transactions t
       WHERE ${whereSql}
       GROUP BY m
       ORDER BY m ASC`
    )
    .all(...params);

  const byMonth = new Map(monthlyDbRows.map((r) => [r.m, r]));

  const monthly = labels.map((label, idx) => {
    const m = idx + 1;
    const row = byMonth.get(m) || { income: 0, expense: 0, count: 0 };
    return {
      month: m,
      label,
      income: row.income,
      expense: row.expense,
      savings: row.income - row.expense,
      count: row.count
    };
  });

  // Summary across selected range
  const summaryRow = db
    .prepare(
      `SELECT
         COALESCE(SUM(CASE WHEN t.type = 'income' THEN t.amount ELSE 0 END), 0) AS total_income,
         COALESCE(SUM(CASE WHEN t.type = 'expense' THEN t.amount ELSE 0 END), 0) AS total_expense,
         COUNT(*) AS transaction_count
       FROM transactions t
       WHERE ${whereSql}`
    )
    .get(...params);

  const days = getDaysBetweenInclusive(rangeStart, rangeEnd);
  const averageDailySpending = Math.round(summaryRow.total_expense / days);

  const topCatWhere = ['t.user_id = ?', 't.transaction_date BETWEEN ? AND ?', "t.type = 'expense'"];
  const topCatParams = [userId, rangeStart, rangeEnd];
  if (categoryId) {
    topCatWhere.push('t.category_id = ?');
    topCatParams.push(categoryId);
  }
  const highestSpendingCategory =
    db
      .prepare(
        `SELECT
           COALESCE(c.name, 'Uncategorized') AS name,
           COALESCE(c.icon, 'tag') AS icon,
           SUM(t.amount) AS total
         FROM transactions t
         LEFT JOIN categories c ON c.id = t.category_id
         WHERE ${topCatWhere.join(' AND ')}
         GROUP BY t.category_id
         ORDER BY total DESC
         LIMIT 1`
      )
      .get(...topCatParams) || null;

  // Budget utilization for active year/month
  const budgetRows = db
    .prepare(
      `SELECT
         b.id,
         b.month,
         b.year,
         b.category_id,
         COALESCE(c.name, 'Overall Monthly Budget') AS name,
         b.amount AS budget_amount,
         COALESCE((
           SELECT SUM(t.amount)
           FROM transactions t
           WHERE t.user_id = b.user_id
             AND t.type = 'expense'
             AND CAST(strftime('%Y', t.transaction_date) AS INTEGER) = b.year
             AND CAST(strftime('%m', t.transaction_date) AS INTEGER) = b.month
             AND (b.category_id IS NULL OR t.category_id = b.category_id)
         ), 0) AS spent_amount
       FROM budgets b
       LEFT JOIN categories c ON c.id = b.category_id
       WHERE b.user_id = ? AND b.year = ? ${month ? 'AND b.month = ?' : ''}
       ORDER BY b.month ASC, b.category_id IS NOT NULL ASC, name ASC`
    )
    .all(...(month ? [userId, effectiveYear, month] : [userId, effectiveYear]))
    .map((b) => ({
      ...b,
      label: `${labels[b.month - 1]} - ${b.name}`,
      ...getBudgetStatus(b.spent_amount, b.budget_amount)
    }));

  return {
    year: effectiveYear,
    month,
    range: { startDate: rangeStart, endDate: rangeEnd, days },
    summary: {
      totalIncome: summaryRow.total_income,
      totalExpenses: summaryRow.total_expense,
      netSavings: summaryRow.total_income - summaryRow.total_expense,
      transactionCount: summaryRow.transaction_count,
      averageDailySpending,
      highestSpendingCategory
    },
    monthly,
    budgets: budgetRows
  };
}

function getCategoryAnalytics(userId, { startDate, endDate, type = 'expense' }) {
  const db = getDb();
  const txType = type === 'income' ? 'income' : 'expense';
  const rows = db
    .prepare(
      `SELECT
         t.category_id,
         COALESCE(c.name, 'Uncategorized') AS name,
         COALESCE(c.icon, 'tag') AS icon,
         SUM(t.amount) AS total,
         COUNT(*) AS count
       FROM transactions t
       LEFT JOIN categories c ON c.id = t.category_id
       WHERE t.user_id = ? AND t.type = ? AND t.transaction_date BETWEEN ? AND ?
       GROUP BY t.category_id
       ORDER BY total DESC`
    )
    .all(userId, txType, startDate, endDate);

  const grandTotal = rows.reduce((sum, r) => sum + r.total, 0);
  return {
    type: txType,
    range: { startDate, endDate },
    total: grandTotal,
    categories: rows.map((r) => ({
      ...r,
      percentage: grandTotal > 0 ? Math.round((r.total / grandTotal) * 1000) / 10 : 0
    }))
  };
}

module.exports = {
  getBudgetStatus,
  getDashboardSummary,
  getDashboardCharts,
  getRealNotifications,
  getMonthlyAnalytics,
  getCategoryAnalytics
};
