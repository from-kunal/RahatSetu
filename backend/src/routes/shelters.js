const express = require('express');
const Shelter = require('../models/Shelter');
const { protect, authorize } = require('../middleware/auth');

const router = express.Router();

// GET /api/shelters - public (shelter locations & occupancy are public safety info)
router.get('/', async (req, res) => {
  try {
    const shelters = await Shelter.find().sort({ ward: 1, name: 1 }).lean();
    res.json(shelters);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// POST /api/shelters (wardAdmin)
router.post('/', protect, authorize('wardAdmin'), async (req, res) => {
  try {
    const { name, ward, capacity, occupied = 0, lat, lng, contact = '', facilities = [] } = req.body;
    if (!name || ward === undefined || capacity === undefined || lat === undefined || lng === undefined) {
      return res.status(400).json({ message: 'name, ward, capacity, lat and lng are required' });
    }
    const shelter = await Shelter.create({
      name,
      ward: Number(ward),
      capacity: Number(capacity),
      occupied: Number(occupied),
      lat: Number(lat),
      lng: Number(lng),
      contact,
      facilities,
    });
    res.status(201).json(shelter);
  } catch (err) {
    res.status(400).json({ message: err.message });
  }
});

module.exports = router;
