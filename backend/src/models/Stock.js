const mongoose = require('mongoose');

const stockSchema = new mongoose.Schema(
  {
    item: {
      type: String,
      required: true,
      enum: ['rice', 'dal', 'oil', 'salt', 'tarpaulin', 'water_jar', 'medicine_kit'],
      index: true,
    },
    qty: { type: Number, required: true, min: 0, default: 0 },
    unit: { type: String, enum: ['kg', 'pcs', 'packet', 'litre'], default: 'kg' },
    warehouse: { type: String, default: 'Tikapur Godam' },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true }
);

stockSchema.index({ item: 1, warehouse: 1 }, { unique: true });

module.exports = mongoose.model('Stock', stockSchema);
