const { resolveDateRange } = require('../utils/dates');
const financeService = require('../services/financeService');

function getSummary(req, res, next) {
  try {
    const { period, startDate, endDate } = resolveDateRange(
      req.query.period || 'this_month',
      req.query.start_date,
      req.query.end_date
    );
    const summary = financeService.getDashboardSummary(req.user.id, startDate, endDate);
    return res.json({
      success: true,
      period,
      ...summary
    });
  } catch (err) {
    return next(err);
  }
}

function getCharts(req, res, next) {
  try {
    const { period, startDate, endDate } = resolveDateRange(
      req.query.period || 'this_month',
      req.query.start_date,
      req.query.end_date
    );
    const charts = financeService.getDashboardCharts(req.user.id, startDate, endDate);
    return res.json({
      success: true,
      period,
      range: { startDate, endDate },
      ...charts
    });
  } catch (err) {
    return next(err);
  }
}

function getNotifications(req, res, next) {
  try {
    const notifications = financeService.getRealNotifications(req.user.id);
    return res.json({
      success: true,
      data: notifications
    });
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  getSummary,
  getCharts,
  getNotifications
};
