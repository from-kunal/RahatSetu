const express = require('express');
const { protect, authorize } = require('../middleware/auth');
const distributionsController = require('../controllers/distributions.controller');

const router = express.Router();

router.get('/mine', protect, authorize('volunteer'), distributionsController.getMyDistributions);
router.get('/', protect, authorize('wardAdmin'), distributionsController.getDistributions);
router.post('/assign', protect, authorize('wardAdmin'), distributionsController.assignDistribution);
router.put('/:id/deliver', protect, authorize('volunteer', 'wardAdmin'), distributionsController.deliverDistribution);

module.exports = router;
