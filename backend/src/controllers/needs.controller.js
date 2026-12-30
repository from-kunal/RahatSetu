const Need = require('../models/Need');
const { emit } = require('../socket');
const { nextHouseId } = require('../utils/houseId');

const URGENCY_RANK = { high: 0, medium: 1, low: 2 };
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const getNeeds = async (req, res) => {
  try {
    const filter = { archivedAt: null };
    if (req.query.ward) filter.ward = Number(req.query.ward);
    if (req.query.status) filter.status = req.query.status;
    if (req.query.urgency) filter.urgency = req.query.urgency;

    const needs = await Need.find(filter).sort({ createdAt: -1 }).lean();
    needs.sort((a, b) => {
      const rank = (URGENCY_RANK[a.urgency] ?? 3) - (URGENCY_RANK[b.urgency] ?? 3);
      return rank || new Date(b.createdAt) - new Date(a.createdAt);
    });
    res.json(needs);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
};

const createNeed = async (req, res) => {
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
    const invalidNeed = needType.find((item) => !Need.NEED_TYPES.includes(item));
    if (invalidNeed) return res.status(400).json({ message: `Unknown need type: ${invalidNeed}` });

    const cleanVulnerable = (Array.isArray(vulnerable) ? vulnerable : []).filter((item) =>
      Need.VULNERABLE.includes(item)
    );
    let finalHouseId = houseId ? String(houseId).trim().toUpperCase() : '';
    if (finalHouseId && !/^TIK-\d{3,8}$/.test(finalHouseId)) {
      return res.status(400).json({ message: 'houseId must look like TIK-078' });
    }
    const knownHousehold =
      finalHouseId && !provisionalHouseId
        ? await Need.exists({ houseId: finalHouseId, archivedAt: null })
        : false;
    if (!knownHousehold) finalHouseId = await nextHouseId();

    const openReport = await Need.exists({ houseId: finalHouseId, status: 'pending', archivedAt: null });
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
      isPotentialDuplicate: Boolean(openReport),
      lat: lat === null || lat === undefined || lat === '' ? null : Number(lat),
      lng: lng === null || lng === undefined || lng === '' ? null : Number(lng),
      tole: String(tole || '').trim(),
    });

    await emit('new-need', need);
    res.status(201).json(need.toObject());
  } catch (err) {
    res.status(400).json({ message: err.message });
  }
};

const updateNeedStatus = async (req, res) => {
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
};

module.exports = { getNeeds, createNeed, updateNeedStatus };
