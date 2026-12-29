/**
 * Maps what a household asks for (needType) to what sits in the godown (Stock.item),
 * and suggests a default delivery quantity for the Assign flow.
 */
const NEED_TO_STOCK_ITEM = {
  rice: 'rice',
  dal: 'dal',
  water: 'water_jar',
  medicine: 'medicine_kit',
  tarpaulin: 'tarpaulin',
  shelter: 'tarpaulin',
};

const DEFAULT_QTY = {
  rice: { qty: 25, unit: 'kg' },
  dal: { qty: 10, unit: 'kg' },
  water: { qty: 4, unit: 'pcs' },
  medicine: { qty: 1, unit: 'packet' },
  tarpaulin: { qty: 2, unit: 'pcs' },
  shelter: { qty: 1, unit: 'pcs' },
};

const normalizeItem = (item) => {
  const key = String(item || '').toLowerCase().trim();
  return NEED_TO_STOCK_ITEM[key] || key;
};

module.exports = { NEED_TO_STOCK_ITEM, DEFAULT_QTY, normalizeItem };
