const mongoose = require('mongoose');

// Mock DHM / BIPAD flood alert feed
const alertSchema = new mongoose.Schema(
  {
    source: { type: String, default: 'DHM / BIPAD' },
    title: { type: String, required: true },
    message: { type: String, required: true },
    level: { type: String, enum: ['green', 'yellow', 'red'], default: 'yellow' },
    time: { type: Date, default: Date.now },
    river: { type: String, default: 'Mohana' },
  },
  { timestamps: true }
);

module.exports = mongoose.model('Alert', alertSchema);
