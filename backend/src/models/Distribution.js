const mongoose = require('mongoose');

const distributionSchema = new mongoose.Schema(
  {
    needId: { type: mongoose.Schema.Types.ObjectId, ref: 'Need', required: true },
    volunteerId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    item: { type: String, required: true, trim: true },
    unit: { type: String, default: 'pcs' },
    qty: { type: Number, required: true, min: 0 },
    status: { type: String, enum: ['assigned', 'delivered'], default: 'assigned', index: true },
    photoUrl: { type: String, default: '' },
    deliveredAt: { type: Date, default: null },
    archivedAt: { type: Date, default: null, index: true },
    archiveId: { type: mongoose.Schema.Types.ObjectId, ref: 'ArchiveBatch', default: null, index: true },
  },
  { timestamps: true }
);

// At most one ACTIVE (assigned) distribution per need - DB-level guard against double dispatch
distributionSchema.index({ needId: 1 }, { unique: true, partialFilterExpression: { status: 'assigned' } });

module.exports = mongoose.model('Distribution', distributionSchema);
