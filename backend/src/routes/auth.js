const express = require('express');
const User = require('../models/User');
const { protect, authorize, signToken } = require('../middleware/auth');

const router = express.Router();

// POST /api/auth/register
router.post('/register', async (req, res) => {
  try {
    const { name, email, password, ward, phone } = req.body;
    if (!name || !email || !password) {
      return res.status(400).json({ message: 'name, email and password are required' });
    }
    if (password.length < 6) {
      return res.status(400).json({ message: 'Password must be at least 6 characters' });
    }
    const exists = await User.findOne({ email: String(email).toLowerCase() });
    if (exists) return res.status(409).json({ message: 'Email already registered' });

    // Public registration ALWAYS creates a citizen. Ignore any role sent by the client:
    // wardAdmin / volunteer accounts are provisioned by an admin, never self-assigned.
    const user = await User.create({
      name,
      email,
      password,
      role: 'citizen',
      ward: ward || 6,
      phone: phone || '',
    });
    const token = signToken(user);
    res.status(201).json({ token, user: user.toPublic() });
  } catch (err) {
    res.status(400).json({ message: err.message });
  }
});

// POST /api/auth/login
router.post('/login', async (req, res) => {
  try {
    const { email, password } = req.body;
    if (!email || !password) return res.status(400).json({ message: 'email and password are required' });
    const user = await User.findOne({ email: String(email).toLowerCase() }).select('+password');
    if (!user || !(await user.matchPassword(password))) {
      return res.status(401).json({ message: 'Invalid email or password' });
    }
    const token = signToken(user);
    res.json({ token, user: user.toPublic() });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// GET /api/auth/me
router.get('/me', protect, (req, res) => res.json({ user: req.user }));

// GET /api/auth/volunteers - wardAdmin needs this to fill the Assign dropdown
router.get('/volunteers', protect, authorize('wardAdmin'), async (req, res) => {
  const volunteers = await User.find({ role: 'volunteer' }).select('name email phone ward').sort({ name: 1 });
  res.json(volunteers.map((v) => ({ id: v._id, name: v.name, email: v.email, phone: v.phone, ward: v.ward })));
});

module.exports = router;
