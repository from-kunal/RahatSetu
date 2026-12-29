const express = require('express');
const Stock = require('../models/Stock');
const { protect, authorize } = require('../middleware/auth');
const { emit } = require('../socket');

const router = express.Router();

const ITEMS = ['rice', 'dal', 'oil', 'salt', 'tarpaulin', 'water_jar', 'medicine_kit'];

// GET /api/stocks - any logged-in user (ward admin dashboard, volunteers)
router.get('/', protect, async (req, res) => {
  const stocks = await Stock.find().sort({ item: 1 }).lean();
  res.json(stocks);
});

// POST /api/stocks - wardAdmin adds stock. If item+warehouse exists, qty is incremented.
router.post('/', protect, authorize('wardAdmin'), async (req, res) => {
  try {
    const { item, qty, unit, warehouse = 'Tikapur Godam' } = req.body;
    if (!ITEMS.includes(item)) return res.status(400).json({ message: `item must be one of ${ITEMS.join(', ')}` });
    const amount = Number(qty);
    if (!Number.isFinite(amount) || amount <= 0) return res.status(400).json({ message: 'qty must be > 0' });

    let stock = await Stock.findOne({ item, warehouse });
    if (stock) {
      stock.qty += amount;
      if (unit) stock.unit = unit;
      stock.updatedBy = req.user._id;
      await stock.save();
    } else {
      stock = await Stock.create({
        item,
        qty: amount,
        unit: unit || 'kg',
        warehouse,
        updatedBy: req.user._id,
      });
    }
    await emit('stock-updated', stock);
    res.status(201).json(stock);
  } catch (err) {
    res.status(400).json({ message: err.message });
  }
});

// PUT /api/stocks/:id - body: { qty } sets absolute qty, or { delta } adds/subtracts.
// Used to correct counts, and kept for manual decrements; the deliver endpoint also decrements.
router.put('/:id', protect, authorize('wardAdmin'), async (req, res) => {
  try {
    const stock = await Stock.findById(req.params.id);
    if (!stock) return res.status(404).json({ message: 'Stock not found' });

    if (req.body.qty !== undefined) {
      const q = Number(req.body.qty);
      if (!Number.isFinite(q) || q < 0) return res.status(400).json({ message: 'qty must be >= 0' });
      stock.qty = q;
    } else if (req.body.delta !== undefined) {
      const d = Number(req.body.delta);
      if (!Number.isFinite(d)) return res.status(400).json({ message: 'delta must be a number' });
      stock.qty = Math.max(0, stock.qty + d);
    } else {
      return res.status(400).json({ message: 'Provide qty or delta' });
    }

    stock.updatedBy = req.user._id;
    await stock.save();
    await emit('stock-updated', stock);
    res.json(stock);
  } catch (err) {
    res.status(400).json({ message: err.message });
  }
});

module.exports = router;
