const crypto = require('crypto');
const User = require('../models/User');
const Otp = require('../models/Otp');
const Distribution = require('../models/Distribution');
const SystemState = require('../models/SystemState');
const { signToken } = require('../middleware/auth');
const { sendOtpEmail } = require('../services/email.service');

const OTP_TTL_MS = 10 * 60 * 1000;
const BOOTSTRAP_STATE_ID = 'initial-admin-bootstrap';
const BOOTSTRAP_CLAIM_TTL_MS = 5 * 60 * 1000;
const DEMO_ACCOUNT_EMAILS = ['admin@tikapur.gov.np', 'ram@redcross.org', 'sita@redcross.org'];
const hashOtp = (otp) => crypto.createHash('sha256').update(String(otp)).digest('hex');

// Normalize Nepali mobile numbers: strip spaces/dashes and the +977 country code.
const normalizePhone = (raw) => {
  let digits = String(raw || '').replace(/[^\d+]/g, '');
  digits = digits.replace(/^\+?977/, '');
  return digits;
};

// POST /api/auth/bootstrap-admin
// One-time first-admin setup. Remove BOOTSTRAP_ADMIN_TOKEN after successful use.
const bootstrapAdmin = async (req, res) => {
  const configuredToken = process.env.BOOTSTRAP_ADMIN_TOKEN;
  if (!configuredToken || configuredToken.length < 32) {
    return res.status(404).json({ message: 'Initial administrator setup is disabled' });
  }

  const suppliedToken = req.get('x-bootstrap-token') || '';
  const configuredBuffer = Buffer.from(configuredToken);
  const suppliedBuffer = Buffer.from(suppliedToken);
  if (
    configuredBuffer.length !== suppliedBuffer.length ||
    !crypto.timingSafeEqual(configuredBuffer, suppliedBuffer)
  ) {
    return res.status(401).json({ message: 'Invalid setup token' });
  }

  const email = typeof req.body.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  const name = typeof req.body.name === 'string' ? req.body.name.trim() : '';
  const password = typeof req.body.password === 'string' ? req.body.password : '';
  const phone = normalizePhone(req.body.phone);
  if (!name || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || password.length < 12) {
    return res.status(400).json({ message: 'Name, valid email, and a password of at least 12 characters are required' });
  }
  if (DEMO_ACCOUNT_EMAILS.includes(email)) {
    return res.status(400).json({ message: 'Choose a new administrator email address' });
  }
  if (phone && !/^9[6-8]\d{8}$/.test(phone)) {
    return res.status(400).json({ message: 'Phone must be a valid 10-digit Nepali mobile number' });
  }

  let claimedAt;
  let user;
  try {
    const existingAdmin = await User.findOne({
      role: 'wardAdmin',
      email: { $nin: DEMO_ACCOUNT_EMAILS },
    }).select('_id');
    if (existingAdmin) {
      return res.status(409).json({ message: 'An administrator already exists; initial setup is closed' });
    }

    claimedAt = new Date();
    const state = await SystemState.findOneAndUpdate(
      {
        _id: BOOTSTRAP_STATE_ID,
        bootstrapAdminId: { $exists: false },
        $or: [
          { bootstrapClaimedAt: { $exists: false } },
          { bootstrapClaimedAt: { $lt: new Date(claimedAt.getTime() - BOOTSTRAP_CLAIM_TTL_MS) } },
        ],
      },
      { $set: { bootstrapClaimedAt: claimedAt } },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );
    if (!state || state.bootstrapClaimedAt.getTime() !== claimedAt.getTime()) {
      return res.status(409).json({ message: 'Initial administrator setup is already in progress or complete' });
    }

    user = await User.create({
      name,
      email,
      password,
      role: 'wardAdmin',
      verified: true,
      ...(phone ? { phone } : {}),
    });
    await SystemState.updateOne(
      { _id: BOOTSTRAP_STATE_ID, bootstrapClaimedAt: claimedAt },
      { $set: { bootstrapAdminId: user._id } }
    );
    return res.status(201).json({
      message: 'Initial administrator created. Remove BOOTSTRAP_ADMIN_TOKEN from the deployment environment now.',
      user: user.toPublic(),
    });
  } catch (err) {
    if (user) {
      await User.deleteOne({ _id: user._id, role: 'wardAdmin' });
    }
    if (claimedAt) {
      await SystemState.deleteOne({
        _id: BOOTSTRAP_STATE_ID,
        bootstrapClaimedAt: claimedAt,
        bootstrapAdminId: { $exists: false },
      });
    }
    if (err.code === 11000) {
      return res.status(409).json({ message: 'Initial administrator setup is already in progress or complete' });
    }
    return res.status(500).json({ message: 'Could not create the initial administrator' });
  }
};

const register = async (req, res) => {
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
      message: 'Account created. Verify your email with the 6-digit OTP sent to you before logging in.',
      user: user.toPublic(),
      emailVerificationSent: true,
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
};

const verifyEmail = async (req, res) => {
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
};

const resendOtp = async (req, res) => {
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
};

const login = async (req, res) => {
  try {
    const { email, password } = req.body;
    if (!email || !password) return res.status(400).json({ message: 'email and password are required' });
    const normalizedEmail = String(email).trim().toLowerCase();
    if (process.env.NODE_ENV === 'production' && DEMO_ACCOUNT_EMAILS.includes(normalizedEmail)) {
      return res.status(401).json({ message: 'Invalid email or password' });
    }
    const user = await User.findOne({ email: normalizedEmail }).select('+password');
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
};

const getMe = (req, res) => res.json({ user: req.user });

const getVolunteers = async (req, res) => {
  const volunteers = await User.find({ role: 'volunteer' }).select('name email phone ward').sort({ name: 1 });
  res.json(volunteers.map((v) => ({ id: v._id, name: v.name, email: v.email, phone: v.phone, ward: v.ward })));
};

// GET /api/auth/users - wardAdmin only: every registered login account, for role management
const getUsers = async (req, res) => {
  const users = await User.find().select('-password').sort({ role: 1, name: 1 }).lean();
  res.json(users.map((u) => ({ ...u, id: u._id })));
};

// PUT /api/auth/users/:id/role - wardAdmin only: make a registered user a
// volunteer, or return a volunteer to citizen. Admin accounts are never
// changed here, and a volunteer with assigned deliveries cannot be demoted.
const updateUserRole = async (req, res) => {
  try {
    const { role } = req.body;
    if (!['volunteer', 'citizen'].includes(role)) {
      return res.status(400).json({ message: 'role must be volunteer or citizen' });
    }
    if (String(req.params.id) === String(req.user._id)) {
      return res.status(400).json({ message: 'You cannot change your own role' });
    }
    const target = await User.findById(req.params.id);
    if (!target) return res.status(404).json({ message: 'User not found' });
    if (target.role === 'wardAdmin') {
      return res.status(403).json({ message: 'Administrator accounts cannot be changed here' });
    }
    if (target.role === role) return res.json({ user: target.toPublic() });
    if (role === 'volunteer' && !target.verified) {
      return res.status(409).json({ message: 'This user must verify their email before becoming a volunteer' });
    }
    if (role === 'citizen' && target.role === 'volunteer') {
      const hasActiveTask = await Distribution.exists({
        volunteerId: target._id,
        status: 'assigned',
        archivedAt: null,
      });
      if (hasActiveTask) {
        return res.status(409).json({ message: 'This volunteer still has assigned deliveries. Complete or reassign them first.' });
      }
    }
    target.role = role;
    await target.save();
    res.json({ message: `${target.name} is now a ${role}`, user: target.toPublic() });
  } catch (err) {
    res.status(400).json({ message: err.message });
  }
};

module.exports = { bootstrapAdmin, register, verifyEmail, resendOtp, login, getMe, getVolunteers, getUsers, updateUserRole };
