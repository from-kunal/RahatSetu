const Stock = require('../models/Stock');
const Distribution = require('../models/Distribution');
const { emit } = require('../socket');
const { STOCK_UNITS, normalizeItem, isValidStockItem } = require('../utils/items');

const getStocks = async (req, res) => {
  const stocks = await Stock.find().sort({ item: 1 }).lean();
  res.json(stocks);
};

const addStock = async (req, res) => {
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
};

const setupStock = async (req, res) => {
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
      // Entries appear only when the admin actually sets a quantity:
      // a 0 row for a new item creates no record (an existing record set
      // to 0 is kept, so "rice 0 left" stays visible after depletion).
      if (row.qty === 0 && !(await Stock.exists({ item: row.item, warehouse: cleanWarehouse }))) {
        continue;
      }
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
};

const updateStock = async (req, res) => {
  try {
    const stock = await Stock.findById(req.params.id);
    if (!stock) return res.status(404).json({ message: 'Stock not found' });

    if (req.body.qty !== undefined) {
      const qty = Number(req.body.qty);
      if (!Number.isFinite(qty) || qty < 0) return res.status(400).json({ message: 'qty must be >= 0' });
      stock.qty = qty;
    } else if (req.body.delta !== undefined) {
      const delta = Number(req.body.delta);
      if (!Number.isFinite(delta)) return res.status(400).json({ message: 'delta must be a number' });
      stock.qty = Math.max(0, stock.qty + delta);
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
};

// DELETE /api/stocks/:id - wardAdmin only: remove a stock entry entirely
// (e.g. an old/demo entry on a live deployment). Blocked while a delivery
// of that item is still assigned, so no task is left without stock.
const deleteStock = async (req, res) => {
  try {
    const stock = await Stock.findById(req.params.id);
    if (!stock) return res.status(404).json({ message: 'Stock not found' });
    const hasAssignedDelivery = await Distribution.exists({
      item: stock.item,
      status: 'assigned',
      archivedAt: null,
    });
    if (hasAssignedDelivery) {
      return res.status(409).json({ message: `Complete or reassign the assigned ${stock.item} deliveries before removing this stock entry` });
    }
    await stock.deleteOne();
    await emit('stock-updated', { _id: stock._id, item: stock.item, deleted: true });
    res.json({ message: 'Stock entry removed', _id: stock._id, item: stock.item });
  } catch (err) {
    res.status(400).json({ message: err.message });
  }
};

module.exports = { getStocks, addStock, setupStock, updateStock, deleteStock };
