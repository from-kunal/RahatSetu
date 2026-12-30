const express = require('express');
const Need = require('../models/Need');
const { protect, authorize } = require('../middleware/auth');
const { emit } = require('../socket');
const { nextHouseId } = require('../utils/houseId');

const router = express.Router();

const URGENCY_RANK = { high: 0, medium: 1, low: 2 };
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// GET /api/needs?ward=6&status=pending  (wardAdmin only)
router.get('/', protect, authorize('wardAdmin'), async (req, res) => {
  try {
    const filter = { archivedAt: null };
    if (req.query.ward) filter.ward = Number(req.query.ward);
    if (req.query.status) filter.status = req.query.status;
    if (req.query.urgency) filter.urgency = req.query.urgency;

    const needs = await Need.find(filter).sort({ createdAt: -1 }).lean();
    // High urgency first, then newest - this is the order the dashboard shows.
    needs.sort((a, b) => {
      const r = (URGENCY_RANK[a.urgency] ?? 3) - (URGENCY_RANK[b.urgency] ?? 3);
      if (r !== 0) return r;
      return new Date(b.createdAt) - new Date(a.createdAt);
    });
    res.json(needs);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// POST /api/needs - PUBLIC. Citizen reports a need (or an offline queue syncs one).
router.post('/', async (req, res) => {
  try {
    const {
      houseId,
      provisionalHouseId = false,
      reporterName,
      phone,
      contactEmail = '',
      ward = 6,
      familySize = 1,
      womanHeaded = false,
      vulnerable = [],
      needType = [],
      isSOS = false,
      lat = null,
      lng = null,
      tole = '',
    } = req.body;

    if (!reporterName || !String(reporterName).trim()) {
      return res.status(400).json({ message: 'reporterName is required' });
    }
    if (!phone || !String(phone).trim()) {
      return res.status(400).json({ message: 'phone is required' });
    }
    const email = String(contactEmail || '').trim().toLowerCase();
    if (email && !EMAIL_REGEX.test(email)) {
      return res.status(400).json({ message: 'Provide a valid email address' });
    }
    if (!Array.isArray(needType) || needType.length === 0) {
      return res.status(400).json({ message: 'Select at least one need' });
    }
    const invalidNeed = needType.find((n) => !Need.NEED_TYPES.includes(n));
    if (invalidNeed) return res.status(400).json({ message: `Unknown need type: ${invalidNeed}` });

    const cleanVulnerable = (Array.isArray(vulnerable) ? vulnerable : []).filter((v) =>
      Need.VULNERABLE.includes(v)
    );

    // New reports get IDs from the server; a known household ID can be reused for duplicate checks.
    let finalHouseId = houseId ? String(houseId).trim().toUpperCase() : '';
    if (finalHouseId && !/^TIK-\d{3,8}$/.test(finalHouseId)) {
      return res.status(400).json({ message: 'houseId must look like TIK-078' });
    }
    const knownHousehold =
      finalHouseId && !provisionalHouseId
        ? await Need.exists({ houseId: finalHouseId, archivedAt: null })
        : false;
    if (!knownHousehold) finalHouseId = await nextHouseId();

    // Duplicate guard: same houseId already has an OPEN (pending) report in this emergency
    const openReport = await Need.exists({ houseId: finalHouseId, status: 'pending', archivedAt: null });
    const isPotentialDuplicate = Boolean(openReport);

    const urgency = Need.computeUrgency({
      isSOS: Boolean(isSOS),
      vulnerable: cleanVulnerable,
      womanHeaded: Boolean(womanHeaded),
      familySize: Number(familySize) || 1,
      needType,
    });

    const need = await Need.create({
      houseId: finalHouseId,
      reporterName: String(reporterName).trim(),
      phone: String(phone).trim(),
      contactEmail: email,
      ward: Number(ward) || 6,
      familySize: Number(familySize) || 1,
      womanHeaded: Boolean(womanHeaded),
      vulnerable: cleanVulnerable,
      needType,
      urgency,
      status: 'pending',
      isSOS: Boolean(isSOS),
      isPotentialDuplicate,
      lat: lat === null || lat === undefined || lat === '' ? null : Number(lat),
      lng: lng === null || lng === undefined || lng === '' ? null : Number(lng),
      tole: String(tole || '').trim(),
    });

    // Let the ward dashboard react to an SOS immediately.
    await emit('new-need', need);

    res.status(201).json(need.toObject());
  } catch (err) {
    res.status(400).json({ message: err.message });
  }
});

// PUT /api/needs/:id/status  (wardAdmin) - body: { status: 'pending'|'assigned'|'delivered' }
router.put('/:id/status', protect, authorize('wardAdmin'), async (req, res) => {
  try {
    const { status } = req.body;
    if (!['pending', 'assigned', 'delivered'].includes(status)) {
      return res.status(400).json({ message: 'status must be pending, assigned or delivered' });
    }
    const need = await Need.findById(req.params.id);
    if (!need) return res.status(404).json({ message: 'Need not found' });
    return res.status(409).json({
      message:
        status === 'assigned'
          ? 'Assign through POST /api/distributions/assign'
          : status === 'delivered'
            ? 'Confirm delivery through PUT /api/distributions/:id/deliver'
            : 'Need status is managed by the assignment and delivery workflow',
    });
  } catch (err) {
    res.status(400).json({ message: err.message });
  }
});

module.exports = router;
