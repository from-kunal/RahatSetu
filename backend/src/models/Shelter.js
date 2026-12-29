const mongoose = require('mongoose');

const shelterSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    ward: { type: Number, required: true },
    capacity: { type: Number, required: true, min: 0 },
    occupied: { type: Number, default: 0, min: 0 },
    lat: { type: Number, required: true },
    lng: { type: Number, required: true },
    contact: { type: String, default: '' },
    facilities: { type: [String], default: [] },
  },
  { timestamps: true }
);

module.exports = mongoose.model('Shelter', shelterSchema);
