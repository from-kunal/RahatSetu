const express = require('express');
const { protect, authorize } = require('../middleware/auth');
const needsController = require('../controllers/needs.controller');

const router = express.Router();

router.get('/', protect, authorize('wardAdmin'), needsController.getNeeds);
router.post('/', protect, needsController.createNeed);
router.put('/:id/status', protect, authorize('wardAdmin'), needsController.updateNeedStatus);

module.exports = router;
