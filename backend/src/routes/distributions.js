const express = require('express');
const Distribution = require('../models/Distribution');
const Need = require('../models/Need');
const Stock = require('../models/Stock');
const User = require('../models/User');
const { protect, authorize } = require('../middleware/auth');
const { emit } = require('../socket');
const { normalizeItem } = require('../utils/items');
const { sendDeliveryEmail } = require('../services/email.service');

const router = express.Router();
const MAX_PROOF_PHOTO_BYTES = 200 * 1024;
const PROOF_PHOTO_PATTERN = /^data:image\/(?:jpeg|png|webp);base64,([A-Za-z0-9+/]+={0,2})$/;

// GET /api/distributions/mine - tasks assigned to the logged-in volunteer
router.get('/mine', protect, authorize('volunteer'), async (req, res) => {
  const tasks = await Distribution.find({ volunteerId: req.user._id, archivedAt: null })
    .select('-otp') // exclude legacy OTPs from records created before OTP delivery was removed
    .populate({ path: 'needId', select: '-contactEmail' })
    .sort({ createdAt: -1 })
    .lean();
  res.json(tasks);
});

// GET /api/distributions - all active assignments (wardAdmin)
router.get('/', protect, authorize('wardAdmin'), async (req, res) => {
  const all = await Distribution.find({ archivedAt: null })
    .select('-otp')
    .populate('needId')
    .populate('volunteerId', 'name email phone')
    .sort({ createdAt: -1 })
    .lean();
  res.json(all);
});

// POST /api/distributions/assign - wardAdmin assigns a volunteer to a need
// body: { needId, volunteerId, item, qty }
router.post('/assign', protect, authorize('wardAdmin'), async (req, res) => {
  try {
    const { needId, volunteerId, item, qty } = req.body;
    if (!needId || !volunteerId || !item || qty === undefined) {
      return res.status(400).json({ message: 'needId, volunteerId, item and qty are required' });
    }
    const amount = Number(qty);
    if (!Number.isFinite(amount) || amount <= 0) return res.status(400).json({ message: 'qty must be > 0' });

    const need = await Need.findById(needId);
    if (!need) return res.status(404).json({ message: 'Need not found' });
    if (need.archivedAt) {
      return res.status(409).json({ message: 'This emergency has been closed. Start a new report for the new emergency.' });
    }
    // One active dispatch per household: a need can only be assigned while it is pending
    if (need.status !== 'pending') {
      return res.status(409).json({
        message: need.status === 'delivered' ? 'Need is already delivered' : 'Need is already assigned to a volunteer',
      });
    }

    const volunteer = await User.findOne({ _id: volunteerId, role: 'volunteer' });
    if (!volunteer) return res.status(404).json({ message: 'Volunteer not found' });

    const stockItem = normalizeItem(item);
    const stock = await Stock.findOne({ item: stockItem });
    if (!stock) return res.status(409).json({ message: `No stock record for ${stockItem}` });
    if (stock.qty < amount) return res.status(409).json({ message: `Insufficient ${stockItem} stock` });

    const distribution = await Distribution.create({
      needId: need._id,
      volunteerId: volunteer._id,
      item: stockItem,
      unit: stock.unit,
      qty: amount,
      status: 'assigned',
    });

    need.status = 'assigned';
    await need.save();

    await emit('need-updated', need);

    const populated = await distribution.populate([
      { path: 'needId' },
      { path: 'volunteerId', select: 'name email phone' },
    ]);
    res.status(201).json(populated);
  } catch (err) {
    if (err && err.code === 11000) {
      return res.status(409).json({ message: 'Need is already assigned to a volunteer' });
    }
    res.status(400).json({ message: err.message });
  }
});

// PUT /api/distributions/:id/deliver - volunteer (or wardAdmin) confirms delivery
// body: { photoUrl }
router.put('/:id/deliver', protect, authorize('volunteer', 'wardAdmin'), async (req, res) => {
  try {
    const { photoUrl = '' } = req.body;
    const distribution = await Distribution.findById(req.params.id);
    if (!distribution) return res.status(404).json({ message: 'Distribution not found' });
    if (distribution.archivedAt) {
      return res.status(409).json({ message: 'This task belongs to a closed emergency' });
    }
    if (distribution.status === 'delivered') {
      return res.status(409).json({ message: 'Already marked delivered' });
    }

    // Only the assigned volunteer (or ward admin) can close this task
    const isAssignedVolunteer = String(distribution.volunteerId) === String(req.user._id);
    if (!isAssignedVolunteer && req.user.role !== 'wardAdmin') {
      return res.status(403).json({ message: 'This task is not assigned to you' });
    }

    const photoMatch = typeof photoUrl === 'string' && PROOF_PHOTO_PATTERN.exec(photoUrl);
    if (!photoMatch || Buffer.from(photoMatch[1], 'base64').length > MAX_PROOF_PHOTO_BYTES) {
      return res.status(400).json({ message: 'Upload a JPEG, PNG or WebP proof photo no larger than 200 KB' });
    }

    const need = await Need.findById(distribution.needId);
    if (!need) return res.status(404).json({ message: 'Need no longer exists' });
    if (need.archivedAt) return res.status(409).json({ message: 'This emergency has been closed' });
    if (need.status === 'delivered') return res.status(409).json({ message: 'Need is already delivered' });

    const now = new Date();
    const claimed = await Distribution.findOneAndUpdate(
      { _id: distribution._id, status: 'assigned' },
      { $set: { status: 'delivered', deliveredAt: now, photoUrl: String(photoUrl || '') } },
      { new: true }
    );
    if (!claimed) return res.status(409).json({ message: 'Task is already being delivered or was delivered' });

    const stockItem = normalizeItem(distribution.item);
    const stock = await Stock.findOneAndUpdate(
      { item: stockItem, qty: { $gte: distribution.qty } },
      { $inc: { qty: -distribution.qty }, $set: { updatedBy: req.user._id, updatedAt: now } },
      { new: true }
    );
    if (!stock) {
      await Distribution.updateOne(
        { _id: claimed._id, status: 'delivered', deliveredAt: now },
        { $set: { status: 'assigned', deliveredAt: null, photoUrl: '' } }
      );
      return res.status(409).json({ message: `Missing or insufficient ${stockItem} stock` });
    }

    const deliveredNeed = await Need.findOneAndUpdate(
      { _id: distribution.needId, status: 'assigned' },
      { $set: { status: 'delivered', deliveredAt: now } },
      { new: true }
    );
    if (!deliveredNeed) {
      const [restoredStock, restoredDistribution] = await Promise.all([
        Stock.updateOne({ _id: stock._id }, { $inc: { qty: distribution.qty } }),
        Distribution.updateOne(
          { _id: claimed._id, status: 'delivered', deliveredAt: now },
          { $set: { status: 'assigned', deliveredAt: null, photoUrl: '' } }
        ),
      ]);
      if (restoredStock.modifiedCount !== 1 || restoredDistribution.modifiedCount !== 1) {
        console.error(`[delivery] rollback incomplete for distribution ${claimed._id}`);
        return res.status(500).json({ message: 'Delivery failed and rollback was incomplete' });
      }
      return res.status(409).json({ message: 'Need is no longer assigned' });
    }

    // Emit AFTER the stock write so clients that re-fetch on need-updated already see the new stock
    await emit('need-updated', deliveredNeed);
    await emit('stock-updated', stock);

    let emailSent = false;
    let emailMessage = '';
    if (need.contactEmail) {
      try {
        await sendDeliveryEmail({
          to: need.contactEmail,
          reporterName: need.reporterName,
          houseId: need.houseId,
          item: distribution.item,
          qty: distribution.qty,
          unit: distribution.unit,
          deliveredAt: now,
        });
        emailSent = true;
      } catch (emailError) {
        console.error(`[delivery-email] failed for distribution ${claimed._id}: ${emailError.message}`);
        emailMessage = 'Delivery was saved, but the reporter email could not be sent.';
      }
    } else {
      emailMessage = 'Delivery was saved, but no reporter email was provided.';
    }

    const populated = await claimed.populate([
      {
        path: 'needId',
        ...(req.user.role === 'volunteer' ? { select: '-contactEmail' } : {}),
      },
      { path: 'volunteerId', select: 'name email phone' },
    ]);
    res.json({ ...populated.toObject(), emailSent, emailMessage });
  } catch (err) {
    res.status(400).json({ message: err.message });
  }
});

module.exports = router;
