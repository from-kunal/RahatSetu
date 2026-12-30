const express = require('express');
const Need = require('../models/Need');
const Stock = require('../models/Stock');
const Shelter = require('../models/Shelter');
const Distribution = require('../models/Distribution');
const ArchiveBatch = require('../models/ArchiveBatch');
const { protect, authorize } = require('../middleware/auth');
const { emit } = require('../socket');

const router = express.Router();

// GET /api/dashboard/summary (wardAdmin) - active emergency only
router.get('/summary', protect, authorize('wardAdmin'), async (req, res) => {
  try {
    const rawWard = req.query.ward;
    const wardNum = rawWard !== undefined && rawWard !== '' ? Number(rawWard) : NaN;
    const ward = Number.isFinite(wardNum) ? wardNum : null;
    const match = { archivedAt: null, ...(ward !== null ? { ward } : {}) };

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

// POST /api/dashboard/clear (wardAdmin) - close the current emergency and start fresh.
// Old needs, distributions and stock snapshot are preserved (archived), never deleted.
router.post('/clear', protect, authorize('wardAdmin'), async (req, res) => {
  try {
    const now = new Date();
    const [needs, distributions, stocks] = await Promise.all([
      Need.find({ archivedAt: null }, { status: 1 }).lean(),
      Distribution.find({ archivedAt: null }, { status: 1 }).lean(),
      Stock.find().sort({ item: 1 }).lean(),
    ]);

    const hasStock = stocks.some((s) => Number(s.qty) > 0);
    if (needs.length === 0 && distributions.length === 0 && !hasStock) {
      return res.status(409).json({ message: 'The dashboard is already empty. There is nothing to archive.' });
    }

    const stats = {
      totalNeeds: needs.length,
      delivered: needs.filter((n) => n.status === 'delivered').length,
      pending: needs.filter((n) => n.status === 'pending').length,
      assigned: needs.filter((n) => n.status === 'assigned').length,
      deliveries: distributions.filter((d) => d.status === 'delivered').length,
      stockSnapshot: stocks.map((s) => ({ item: s.item, qty: s.qty, unit: s.unit })),
    };

    const defaultName = `Emergency archived ${now.toLocaleDateString('en-GB', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    })}`;
    const label = String((req.body && req.body.name) || '').trim().slice(0, 80) || defaultName;

    const batch = await ArchiveBatch.create({
      name: label,
      closedAt: now,
      closedBy: req.user._id,
      stats,
    });

    const [needUpdate, distUpdate] = await Promise.all([
      Need.updateMany({ archivedAt: null }, { $set: { archivedAt: now, archiveId: batch._id } }),
      Distribution.updateMany({ archivedAt: null }, { $set: { archivedAt: now, archiveId: batch._id } }),
    ]);

    if (stocks.length > 0) {
      await Stock.updateMany({}, { $set: { qty: 0, updatedBy: req.user._id } });
    }

    await emit('emergency-cleared', {
      archiveId: String(batch._id),
      name: batch.name,
      closedAt: batch.closedAt,
      stats: {
        totalNeeds: stats.totalNeeds,
        delivered: stats.delivered,
        pending: stats.pending,
        assigned: stats.assigned,
        deliveries: stats.deliveries,
      },
    });

    res.json({
      message: 'Dashboard cleared. Previous records are preserved in Past Deliveries.',
      batch: {
        id: String(batch._id),
        name: batch.name,
        closedAt: batch.closedAt,
        stats,
      },
      archived: {
        needs: needUpdate.modifiedCount,
        distributions: distUpdate.modifiedCount,
      },
    });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

module.exports = router;
