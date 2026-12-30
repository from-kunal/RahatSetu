const express = require('express');
const Need = require('../models/Need');
const Stock = require('../models/Stock');
const Distribution = require('../models/Distribution');
const Alert = require('../models/Alert');
const ArchiveBatch = require('../models/ArchiveBatch');
const { peekNextHouseId } = require('../utils/houseId');

const router = express.Router();

/**
 * GET /api/public/transparency - NO AUTH.
 * Public proof of relief. Returns household-safe details plus delivery records
 * (who delivered, what item/qty, when). NEVER returns name, phone, email,
 * exact home coordinates, or raw photo-proof URLs.
 */
router.get('/transparency', async (req, res) => {
  try {
    const [needs, wards, stock, usedAgg, latest, distributions] = await Promise.all([
      Need.find(
        { archivedAt: null },
        { _id: 1, houseId: 1, ward: 1, needType: 1, status: 1, deliveredAt: 1, createdAt: 1 }
      )
        .sort({ createdAt: -1 })
        .lean(),
      Need.aggregate([
        { $match: { archivedAt: null } },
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
        { $match: { status: 'delivered', archivedAt: null } },
        { $group: { _id: '$item', qty: { $sum: '$qty' } } },
        { $sort: { _id: 1 } },
      ]),
      Need.findOne({ archivedAt: null }, { updatedAt: 1 }).sort({ updatedAt: -1 }).lean(),
      Distribution.find({ status: { $in: ['assigned', 'delivered'] }, archivedAt: null })
        .populate('volunteerId', 'name')
        .select('needId item unit qty status deliveredAt photoUrl volunteerId')
        .sort({ deliveredAt: 1, createdAt: 1 })
        .lean(),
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

    const deliveriesByNeed = new Map();
    for (const d of distributions) {
      const needKey = String(d.needId && d.needId._id ? d.needId._id : d.needId);
      const entry = {
        item: d.item,
        qty: d.qty,
        unit: unitByItem[d.item] || d.unit || 'pcs',
        status: d.status,
        deliveredAt: d.deliveredAt || null,
        deliveredBy: (d.volunteerId && d.volunteerId.name) || 'Volunteer',
        photoProof: Boolean(d.photoUrl),
      };
      if (!deliveriesByNeed.has(needKey)) deliveriesByNeed.set(needKey, []);
      deliveriesByNeed.get(needKey).push(entry);
    }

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
        createdAt: n.createdAt || null,
        deliveries: deliveriesByNeed.get(String(n._id)) || [],
      })),
      stockUsed,
      stockRemaining: stock,
    });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

/**
 * GET /api/public/archive - NO AUTH.
 * Permanent record of deliveries from closed emergencies. Only anonymized household
 * IDs, ward, items, delivering volunteer name and timestamps - never PII or photo URLs.
 */
router.get('/archive', async (req, res) => {
  try {
    const [batches, distributions, stocks] = await Promise.all([
      ArchiveBatch.find().sort({ closedAt: -1 }).lean(),
      Distribution.find({ status: 'delivered', archivedAt: { $ne: null } })
        .populate('needId', 'houseId ward needType')
        .populate('volunteerId', 'name')
        .select('archiveId needId item unit qty status deliveredAt photoUrl volunteerId')
        .sort({ deliveredAt: -1 })
        .lean(),
      Stock.find({}, { item: 1, unit: 1 }).lean(),
    ]);

    const unitByItem = Object.fromEntries(stocks.map((s) => [s.item, s.unit]));
    for (const batch of batches) {
      for (const snap of (batch.stats && batch.stats.stockSnapshot) || []) {
        if (!unitByItem[snap.item]) unitByItem[snap.item] = snap.unit;
      }
    }

    const batchName = Object.fromEntries(batches.map((b) => [String(b._id), b.name]));

    res.json({
      generatedAt: new Date().toISOString(),
      batches: batches.map((b) => ({
        id: String(b._id),
        name: b.name,
        closedAt: b.closedAt,
        stats: {
          totalNeeds: b.stats ? b.stats.totalNeeds : 0,
          delivered: b.stats ? b.stats.delivered : 0,
          pending: b.stats ? b.stats.pending : 0,
          assigned: b.stats ? b.stats.assigned : 0,
          deliveries: b.stats ? b.stats.deliveries : 0,
          stockSnapshot: (b.stats && b.stats.stockSnapshot) || [],
        },
      })),
      deliveries: distributions.map((d) => {
        const need = d.needId && typeof d.needId === 'object' ? d.needId : {};
        return {
          archiveId: d.archiveId ? String(d.archiveId) : '',
          archiveName: (d.archiveId && batchName[String(d.archiveId)]) || 'Past emergency',
          houseId: need.houseId || '—',
          ward: need.ward === undefined ? null : need.ward,
          needType: need.needType || [],
          item: d.item,
          qty: d.qty,
          unit: unitByItem[d.item] || d.unit || 'pcs',
          status: d.status,
          deliveredAt: d.deliveredAt || null,
          deliveredBy: (d.volunteerId && d.volunteerId.name) || 'Volunteer',
          photoProof: Boolean(d.photoUrl),
        };
      }),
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
