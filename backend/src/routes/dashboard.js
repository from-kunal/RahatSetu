const express = require('express');
const { protect, authorize } = require('../middleware/auth');
const dashboardController = require('../controllers/dashboard.controller');

const router = express.Router();

router.get('/summary', protect, authorize('wardAdmin'), dashboardController.getSummary);
router.post('/clear', protect, authorize('wardAdmin'), dashboardController.clearDashboard);

module.exports = router;
