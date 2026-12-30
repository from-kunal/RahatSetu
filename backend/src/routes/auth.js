const express = require('express');
const { protect, authorize } = require('../middleware/auth');
const authController = require('../controllers/auth.controller');

const router = express.Router();

router.post('/bootstrap-admin', authController.bootstrapAdmin);
router.post('/register', authController.register);
router.post('/verify-email', authController.verifyEmail);
router.post('/resend-otp', authController.resendOtp);
router.post('/login', authController.login);
router.get('/me', protect, authController.getMe);
router.get('/volunteers', protect, authorize('wardAdmin'), authController.getVolunteers);

module.exports = router;
