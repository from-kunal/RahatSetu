const mongoose = require('mongoose');

const NEED_TYPES = ['rice', 'dal', 'water', 'medicine', 'tarpaulin', 'shelter'];
const VULNERABLE = ['elderly', 'disabled', 'pregnant', 'child', 'chronic_ill'];

const needSchema = new mongoose.Schema(
  {
    houseId: { type: String, required: true, index: true, trim: true, uppercase: true }, // e.g. TIK-078
    reporterName: { type: String, required: true, trim: true }, // PRIVATE - never returned by /api/public
    phone: { type: String, required: true, trim: true }, // PRIVATE
    contactEmail: { type: String, default: '', trim: true, lowercase: true }, // PRIVATE
    ward: { type: Number, default: 6, min: 1, max: 9 },
    familySize: { type: Number, default: 1, min: 1, max: 30 },
    womanHeaded: { type: Boolean, default: false },
    vulnerable: { type: [String], enum: VULNERABLE, default: [] },
    needType: {
      type: [String],
      enum: NEED_TYPES,
      validate: (v) => Array.isArray(v) && v.length > 0,
      required: true,
    },
    urgency: { type: String, enum: ['high', 'medium', 'low'], default: 'low', index: true },
    status: { type: String, enum: ['pending', 'assigned', 'delivered'], default: 'pending', index: true },
    isSOS: { type: Boolean, default: false },
    isPotentialDuplicate: { type: Boolean, default: false },
    lat: { type: Number, default: null },
    lng: { type: Number, default: null },
    tole: { type: String, default: '', trim: true },
    deliveredAt: { type: Date, default: null },
    archivedAt: { type: Date, default: null, index: true },
    archiveId: { type: mongoose.Schema.Types.ObjectId, ref: 'ArchiveBatch', default: null, index: true },
  },
  { timestamps: true }
);

/**
 * Auto-urgency rule (the core of RahatSetu's triage):
 * SOS OR any vulnerable member OR woman-headed household => HIGH.
 * Otherwise medium if large family or medicine/water requested, else low.
 */
needSchema.statics.computeUrgency = function ({ isSOS, vulnerable = [], womanHeaded, familySize = 1, needType = [] }) {
  if (isSOS || vulnerable.length > 0 || womanHeaded) return 'high';
  if (familySize >= 5 || needType.includes('medicine') || needType.includes('water')) return 'medium';
  return 'low';
};

needSchema.index({ houseId: 1, status: 1 });

const Need = mongoose.model('Need', needSchema);
Need.NEED_TYPES = NEED_TYPES;
Need.VULNERABLE = VULNERABLE;

module.exports = Need;
