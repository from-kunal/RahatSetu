const express = require('express');
const { protect, authorize } = require('../middleware/auth');
const sheltersController = require('../controllers/shelters.controller');

const router = express.Router();

router.get('/', sheltersController.getShelters);
router.post('/', protect, authorize('wardAdmin'), sheltersController.createShelter);

module.exports = router;
