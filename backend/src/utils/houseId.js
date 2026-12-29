const mongoose = require('mongoose');
const Need = require('../models/Need');

// Atomic sequence so two simultaneous first-time reports never get the same house ID.
const counterSchema = new mongoose.Schema({ _id: String, seq: { type: Number, default: 0 } });
const Counter = mongoose.models.Counter || mongoose.model('Counter', counterSchema);

const maxHouseId = async () => {
  const rows = await Need.find({ houseId: /^TIK-\d+$/ }, { houseId: 1 }).lean();
  return rows.reduce((max, row) => {
    const n = parseInt(String(row.houseId).replace(/^TIK-/i, ''), 10);
    return Number.isNaN(n) ? max : Math.max(max, n);
  }, 0);
};

/** Returns the next sequential house ID without reserving or consuming it. */
const peekNextHouseId = async () => {
  const [maxStoredId, counter] = await Promise.all([
    maxHouseId(),
    Counter.findById('houseId').lean(),
  ]);
  return `TIK-${String(Math.max(maxStoredId, counter?.seq || 0) + 1).padStart(3, '0')}`;
};

/** Returns the next sequential house ID, e.g. TIK-061. */
const nextHouseId = async () => {
  // Re-sync the counter with any client-supplied house IDs (e.g. offline reports) first
  const max = await maxHouseId();
  await Counter.updateOne({ _id: 'houseId' }, { $max: { seq: max } }, { upsert: true });
  const counter = await Counter.findOneAndUpdate({ _id: 'houseId' }, { $inc: { seq: 1 } }, { new: true });
  return `TIK-${String(counter.seq).padStart(3, '0')}`;
};

/** Seed-only: start the sequence fresh. */
const resetHouseIdCounter = () => Counter.deleteOne({ _id: 'houseId' });

module.exports = { nextHouseId, peekNextHouseId, resetHouseIdCounter, Counter };
