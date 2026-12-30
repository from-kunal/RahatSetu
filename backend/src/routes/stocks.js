const express = require('express');
const { protect, authorize } = require('../middleware/auth');
const stocksController = require('../controllers/stocks.controller');

const router = express.Router();

router.get('/', protect, stocksController.getStocks);
router.post('/', protect, authorize('wardAdmin'), stocksController.addStock);
router.put('/setup', protect, authorize('wardAdmin'), stocksController.setupStock);
router.put('/:id', protect, authorize('wardAdmin'), stocksController.updateStock);
router.delete('/:id', protect, authorize('wardAdmin'), stocksController.deleteStock);

module.exports = router;
