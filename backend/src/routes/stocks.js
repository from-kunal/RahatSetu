const express = require('express');
const Stock = require('../models/Stock');
const { protect, authorize } = require('../middleware/auth');
const { emit } = require('../socket');
const { STOCK_UNITS, normalizeItem, isValidStockItem } = require('../utils/items');

const router = express.Router();

// GET /api/stocks - any logged-in user (ward admin dashboard, volunteers)
router.get('/', protect, async (req, res) => {
  const stocks = await Stock.find().sort({ item: 1 }).lean();
  res.json(stocks);
});

// POST /api/stocks - wardAdmin adds stock (existing item is incremented, a new custom item is created).
router.post('/', protect, authorize('wardAdmin'), async (req, res) => {
  try {
    const { item: rawItem, qty, unit, warehouse = 'Tikapur Godam' } = req.body;
    const item = normalizeItem(rawItem);
    if (!isValidStockItem(item)) {
      return res.status(400).json({ message: 'Enter a valid item name (letters, numbers or spaces, 2-40 characters)' });
    }
    const amount = Number(qty);
    if (!Number.isFinite(amount) || amount <= 0) return res.status(400).json({ message: 'qty must be > 0' });
    if (unit !== undefined && unit !== '' && !STOCK_UNITS.includes(unit)) {
      return res.status(400).json({ message: `unit must be one of ${STOCK_UNITS.join(', ')}` });
    }
    const cleanWarehouse = String(warehouse || 'Tikapur Godam').trim() || 'Tikapur Godam';

    let stock = await Stock.findOne({ item, warehouse: cleanWarehouse });
    if (stock) {
      stock.qty += amount;
      stock.updatedBy = req.user._id;
      await stock.save();
    } else {
      stock = await Stock.create({
        item,
        qty: amount,
        unit: STOCK_UNITS.includes(unit) ? unit : 'kg',
        warehouse: cleanWarehouse,
        updatedBy: req.user._id,
      });
    }
    await emit('stock-updated', stock);
    res.status(201).json(stock);
  } catch (err) {
    res.status(400).json({ message: err.message });
  }
});

// PUT /api/stocks/setup - wardAdmin sets the starting / corrected quantity for each item.
// body: { items: [{ item, qty, unit }], warehouse? }
router.put('/setup', protect, authorize('wardAdmin'), async (req, res) => {
  try {
    const { items, warehouse = 'Tikapur Godam' } = req.body;
    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ message: 'Provide at least one stock item' });
    }
    const cleanWarehouse = String(warehouse || 'Tikapur Godam').trim() || 'Tikapur Godam';

    const cleaned = new Map();
    for (const row of items) {
      const item = normalizeItem(row && row.item);
      if (!isValidStockItem(item)) {
        return res.status(400).json({ message: `Invalid item name: ${row && row.item ? row.item : ''}` });
      }
      const qty = Number(row && row.qty);
      if (!Number.isFinite(qty) || qty < 0) {
        return res.status(400).json({ message: `Quantity for ${item} must be 0 or more` });
      }
      const unit = (row && row.unit) || 'kg';
      if (!STOCK_UNITS.includes(unit)) {
        return res.status(400).json({ message: `Unit for ${item} must be one of ${STOCK_UNITS.join(', ')}` });
      }
      cleaned.set(item, { item, qty, unit });
    }

    const saved = [];
    for (const row of cleaned.values()) {
      const stock = await Stock.findOneAndUpdate(
        { item: row.item, warehouse: cleanWarehouse },
        { $set: { qty: row.qty, unit: row.unit, updatedBy: req.user._id } },
        { upsert: true, new: true, setDefaultsOnInsert: true }
      );
      saved.push(stock);
    }
    for (const stock of saved) await emit('stock-updated', stock);

    const all = await Stock.find().sort({ item: 1 }).lean();
    res.json(all);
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
