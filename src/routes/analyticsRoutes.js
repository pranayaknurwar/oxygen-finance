const express = require('express');
const analyticsController = require('../controllers/analyticsController');
const { requireAuth } = require('../middleware/auth');

const router = express.Router();

router.use(requireAuth);

router.get('/monthly', analyticsController.getMonthly);
router.get('/categories', analyticsController.getCategories);
router.get('/export', analyticsController.exportAnalytics);

module.exports = router;
