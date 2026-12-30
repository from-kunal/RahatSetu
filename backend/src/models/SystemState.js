const mongoose = require('mongoose');

const systemStateSchema = new mongoose.Schema(
  {
    _id: { type: String, required: true },
    bootstrapClaimedAt: { type: Date },
    bootstrapAdminId: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  },
  { versionKey: false }
);

module.exports = mongoose.model('SystemState', systemStateSchema);
