const express = require('express');
const publicController = require('../controllers/public.controller');

const router = express.Router();

router.get('/transparency', publicController.getTransparency);
router.get('/archive', publicController.getArchive);
router.get('/alerts', publicController.getAlerts);
router.get('/next-house-id', publicController.getNextHouseId);

module.exports = router;
