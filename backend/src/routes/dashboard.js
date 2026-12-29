const express = require('express');
const Need = require('../models/Need');
const Stock = require('../models/Stock');
const Shelter = require('../models/Shelter');
const { protect, authorize } = require('../middleware/auth');

const router = express.Router();

// GET /api/dashboard/summary (wardAdmin)
router.get('/summary', protect, authorize('wardAdmin'), async (req, res) => {
  try {
    const rawWard = req.query.ward;
    const wardNum = rawWard !== undefined && rawWard !== '' ? Number(rawWard) : NaN;
    const ward = Number.isFinite(wardNum) ? wardNum : null;
    const match = ward !== null ? { ward } : {};

    const [total, pending, assigned, delivered, priorityCount, stockLeft, shelters] = await Promise.all([
      Need.countDocuments(match),
      Need.countDocuments({ ...match, status: 'pending' }),
      Need.countDocuments({ ...match, status: 'assigned' }),
      Need.countDocuments({ ...match, status: 'delivered' }),
      Need.countDocuments({ ...match, urgency: 'high', status: { $ne: 'delivered' } }),
      Stock.find().sort({ item: 1 }).lean(),
      Shelter.find().sort({ ward: 1, name: 1 }).lean(),
    ]);

    res.json({
      total,
      pending,
      assigned,
      delivered,
      priorityCount,
      servedPercent: total ? Math.round((delivered / total) * 100) : 0,
      stockLeft,
      shelters,
    });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

module.exports = router;
