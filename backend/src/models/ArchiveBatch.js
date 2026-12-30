const mongoose = require('mongoose');

const archiveBatchSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    closedAt: { type: Date, default: Date.now, index: true },
    closedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    stats: {
      totalNeeds: { type: Number, default: 0 },
      delivered: { type: Number, default: 0 },
      pending: { type: Number, default: 0 },
      assigned: { type: Number, default: 0 },
      deliveries: { type: Number, default: 0 },
      stockSnapshot: [
        {
          item: { type: String, required: true },
          qty: { type: Number, default: 0 },
          unit: { type: String, default: 'pcs' },
        },
      ],
    },
  },
  { timestamps: true }
);

module.exports = mongoose.model('ArchiveBatch', archiveBatchSchema);
