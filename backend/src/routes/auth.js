const express = require('express');
const crypto = require('crypto');
const User = require('../models/User');
const Otp = require('../models/Otp');
const { protect, authorize, signToken } = require('../middleware/auth');
const { sendOtpEmail } = require('../services/email.service');

const OTP_TTL_MS = 10 * 60 * 1000;
const hashOtp = (otp) => crypto.createHash('sha256').update(String(otp)).digest('hex');

const router = express.Router();

// Normalize Nepali mobile numbers: strip spaces/dashes and the +977 country code.
const normalizePhone = (raw) => {
  let digits = String(raw || '').replace(/[^\d+]/g, '');
  digits = digits.replace(/^\+?977/, '');
  return digits;
};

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
    const cleanPhone = normalizePhone(phone);
    if (!/^9[6-8]\d{8}$/.test(cleanPhone)) {
      return res.status(400).json({ message: 'A valid 10-digit Nepali mobile number is required (e.g. 9812345678)' });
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
      phone: cleanPhone,
      verified: false,
    });
    const otp = String(crypto.randomInt(100000, 1000000));
    await Otp.findOneAndUpdate(
      { email: String(email).toLowerCase() },
      {
        $set: {
          user: user._id,
          otpHash: hashOtp(otp),
          expiresAt: new Date(Date.now() + OTP_TTL_MS),
        },
      },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );
    await sendOtpEmail(String(email).toLowerCase(), otp);
    res.status(201).json({
      message: 'Account created. Check email for your 6-digit verification code.',
      user: user.toPublic(),
      requiresVerification: true,
    });
  } catch (err) {
    if (req.body && req.body.email) {
      await Promise.allSettled([
        User.deleteOne({ email: String(req.body.email).toLowerCase(), verified: false }),
        Otp.deleteMany({ email: String(req.body.email).toLowerCase() }),
      ]);
    }
    res.status(400).json({ message: err.message });
  }
});

// POST /api/auth/verify-email
router.post('/verify-email', async (req, res) => {
  try {
    const email = typeof req.body.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const otp = req.body.otp == null ? '' : String(req.body.otp).trim();
    if (!email || !/^\d{6}$/.test(otp)) {
      return res.status(400).json({ message: 'Email and a 6-digit OTP are required' });
    }
    const otpDoc = await Otp.findOne({ email, otpHash: hashOtp(otp) });
    if (!otpDoc) return res.status(400).json({ message: 'Invalid OTP or email' });
    if (otpDoc.expiresAt <= new Date()) {
      await Otp.deleteOne({ _id: otpDoc._id });
      return res.status(400).json({ message: 'OTP has expired. Register again or request a new code.' });
    }
    const user = await User.findByIdAndUpdate(otpDoc.user, { verified: true }, { new: true }).select('+password');
    if (!user) return res.status(404).json({ message: 'User not found' });
    await Otp.deleteMany({ email });
    const token = signToken(user);
    res.json({ message: 'Email verified successfully', token, user: user.toPublic() });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
});

// POST /api/auth/resend-otp
router.post('/resend-otp', async (req, res) => {
  try {
    const email = typeof req.body.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    if (!email) return res.status(400).json({ message: 'Email is required' });
    const user = await User.findOne({ email });
    if (!user) return res.status(404).json({ message: 'Account not found' });
    if (user.verified) return res.status(400).json({ message: 'Account is already verified' });
    const otp = String(crypto.randomInt(100000, 1000000));
    await Otp.findOneAndUpdate(
      { email },
      { $set: { user: user._id, otpHash: hashOtp(otp), expiresAt: new Date(Date.now() + OTP_TTL_MS) } },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );
    await sendOtpEmail(email, otp);
    res.json({ message: 'A new verification code was sent to your email' });
  } catch (err) {
    res.status(500).json({ message: err.message });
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
    if (!user.verified) {
      return res.status(403).json({ message: 'Please verify your email before logging in', requiresVerification: true });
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
