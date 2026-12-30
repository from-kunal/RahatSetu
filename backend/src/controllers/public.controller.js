const Need = require('../models/Need');
const Stock = require('../models/Stock');
const Distribution = require('../models/Distribution');
const Alert = require('../models/Alert');
const ArchiveBatch = require('../models/ArchiveBatch');
const { peekNextHouseId } = require('../utils/houseId');

const getTransparency = async (req, res) => {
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
    const delivered = needs.filter((need) => need.status === 'delivered').length;
    const pending = needs.filter((need) => need.status === 'pending').length;
    const assigned = needs.filter((need) => need.status === 'assigned').length;
    const unitByItem = Object.fromEntries(stock.map((item) => [item.item, item.unit]));
    const stockUsed = usedAgg.map((item) => ({
      item: item._id,
      qty: item.qty,
      unit: unitByItem[item._id] || 'pcs',
    }));

    const deliveriesByNeed = new Map();
    for (const distribution of distributions) {
      const needKey = String(
        distribution.needId && distribution.needId._id ? distribution.needId._id : distribution.needId
      );
      const entry = {
        item: distribution.item,
        qty: distribution.qty,
        unit: unitByItem[distribution.item] || distribution.unit || 'pcs',
        status: distribution.status,
        deliveredAt: distribution.deliveredAt || null,
        deliveredBy: (distribution.volunteerId && distribution.volunteerId.name) || 'Volunteer',
        photoProof: Boolean(distribution.photoUrl),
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
      wards: wards.map((ward) => ({
        ward: ward._id,
        total: ward.total,
        delivered: ward.delivered,
        assigned: ward.assigned,
        pending: ward.pending,
        servedPercent: ward.total ? Math.round((ward.delivered / ward.total) * 100) : 0,
      })),
      needs: needs.map((need) => ({
        houseId: need.houseId,
        ward: need.ward,
        needType: need.needType,
        status: need.status,
        deliveredAt: need.deliveredAt || null,
        createdAt: need.createdAt || null,
        deliveries: deliveriesByNeed.get(String(need._id)) || [],
      })),
      stockUsed,
      stockRemaining: stock,
    });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
};

const getArchive = async (req, res) => {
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

    const unitByItem = Object.fromEntries(stocks.map((stock) => [stock.item, stock.unit]));
    for (const batch of batches) {
      for (const snapshot of (batch.stats && batch.stats.stockSnapshot) || []) {
        if (!unitByItem[snapshot.item]) unitByItem[snapshot.item] = snapshot.unit;
      }
    }
    const batchName = Object.fromEntries(batches.map((batch) => [String(batch._id), batch.name]));

    res.json({
      generatedAt: new Date().toISOString(),
      batches: batches.map((batch) => ({
        id: String(batch._id),
        name: batch.name,
        closedAt: batch.closedAt,
        stats: {
          totalNeeds: batch.stats ? batch.stats.totalNeeds : 0,
          delivered: batch.stats ? batch.stats.delivered : 0,
          pending: batch.stats ? batch.stats.pending : 0,
          assigned: batch.stats ? batch.stats.assigned : 0,
          deliveries: batch.stats ? batch.stats.deliveries : 0,
          stockSnapshot: (batch.stats && batch.stats.stockSnapshot) || [],
        },
      })),
      deliveries: distributions.map((distribution) => {
        const need = distribution.needId && typeof distribution.needId === 'object' ? distribution.needId : {};
        return {
          archiveId: distribution.archiveId ? String(distribution.archiveId) : '',
          archiveName: (distribution.archiveId && batchName[String(distribution.archiveId)]) || 'Past emergency',
          houseId: need.houseId || '—',
          ward: need.ward === undefined ? null : need.ward,
          needType: need.needType || [],
          item: distribution.item,
          qty: distribution.qty,
          unit: unitByItem[distribution.item] || distribution.unit || 'pcs',
          status: distribution.status,
          deliveredAt: distribution.deliveredAt || null,
          deliveredBy: (distribution.volunteerId && distribution.volunteerId.name) || 'Volunteer',
          photoProof: Boolean(distribution.photoUrl),
        };
      }),
    });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
};

const getAlerts = async (req, res) => {
  try {
    const alerts = await Alert.find().sort({ time: -1 }).limit(5).lean();
    res.json(alerts);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
};

const getNextHouseId = async (req, res) => {
  try {
    const houseId = await peekNextHouseId();
    res.json({ houseId });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
};

module.exports = { getTransparency, getArchive, getAlerts, getNextHouseId };
