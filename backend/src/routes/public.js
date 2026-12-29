const express = require('express');
const Need = require('../models/Need');
const Stock = require('../models/Stock');
const Distribution = require('../models/Distribution');
const Alert = require('../models/Alert');
const { peekNextHouseId } = require('../utils/houseId');

const router = express.Router();

/**
 * GET /api/public/transparency - NO AUTH.
 * Public proof of relief. Returns ONLY { houseId, ward, needType, status, deliveredAt } per need.
 * NEVER returns reporterName, phone or exact home coordinates.
 */
router.get('/transparency', async (req, res) => {
  try {
    const [needs, wards, stock, usedAgg, latest] = await Promise.all([
      Need.find(
        {},
        { houseId: 1, ward: 1, needType: 1, status: 1, deliveredAt: 1, createdAt: 1, _id: 0 }
      )
        .sort({ createdAt: -1 })
        .lean(),
      Need.aggregate([
        {
          $group: {
            _id: '$ward',
            total: { $sum: 1 },
            delivered: { $sum: { $cond: [{ $eq: ['$status', 'delivered'] }, 1, 0] } },
            assigned: { $sum: { $cond: [{ $eq: ['$status', 'assigned'] }, 1, 0] } },
            pending: { $sum: { $cond: [{ $eq: ['$status', 'pending'] }, 1, 0] } },
          },
        },
        { $sort: { _id: 1 } },
      ]),
      Stock.find({}, { item: 1, qty: 1, unit: 1, _id: 0 }).sort({ item: 1 }).lean(),
      Distribution.aggregate([
        { $match: { status: 'delivered' } },
        { $group: { _id: '$item', qty: { $sum: '$qty' } } },
        { $sort: { _id: 1 } },
      ]),
      Need.findOne({}, { updatedAt: 1 }).sort({ updatedAt: -1 }).lean(),
    ]);

    const total = needs.length;
    const delivered = needs.filter((n) => n.status === 'delivered').length;
    const pending = needs.filter((n) => n.status === 'pending').length;
    const assigned = needs.filter((n) => n.status === 'assigned').length;

    const unitByItem = Object.fromEntries(stock.map((s) => [s.item, s.unit]));
    const stockUsed = usedAgg.map((u) => ({
      item: u._id,
      qty: u.qty,
      unit: unitByItem[u._id] || 'pcs',
    }));

    res.json({
      generatedAt: new Date().toISOString(),
      lastUpdated: latest ? latest.updatedAt : null,
      totals: {
        total,
        delivered,
        pending,
        assigned,
        servedPercent: total ? Math.round((delivered / total) * 100) : 0,
      },
      wards: wards.map((w) => ({
        ward: w._id,
        total: w.total,
        delivered: w.delivered,
        assigned: w.assigned,
        pending: w.pending,
        servedPercent: w.total ? Math.round((w.delivered / w.total) * 100) : 0,
      })),
      needs: needs.map((n) => ({
        houseId: n.houseId,
        ward: n.ward,
        needType: n.needType,
        status: n.status,
        deliveredAt: n.deliveredAt || null,
      })),
      stockUsed,
      stockRemaining: stock,
    });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// GET /api/public/alerts - latest mock DHM/BIPAD alert (NO AUTH)
router.get('/alerts', async (req, res) => {
  try {
    const alerts = await Alert.find().sort({ time: -1 }).limit(5).lean();
    res.json(alerts);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// GET /api/public/next-house-id - lets the report form show the ID it will get
router.get('/next-house-id', async (req, res) => {
  try {
    const houseId = await peekNextHouseId();
    res.json({ houseId });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

module.exports = router;
