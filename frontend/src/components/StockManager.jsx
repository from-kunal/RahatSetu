import { useEffect, useRef, useState } from 'react';
import { useDispatch } from 'react-redux';
import StockCard from './StockCard';
import { addStock, deleteStock, saveStockSetup } from '../store/slices/stockSlice';
import { displayItemName } from '../i18n/translations';

const UNITS = ['kg', 'pcs', 'packet', 'litre'];
const STANDARD_ITEMS = [
  { item: 'rice', unit: 'kg' },
  { item: 'dal', unit: 'kg' },
  { item: 'oil', unit: 'litre' },
  { item: 'salt', unit: 'kg' },
  { item: 'water_jar', unit: 'pcs' },
  { item: 'tarpaulin', unit: 'pcs' },
  { item: 'medicine_kit', unit: 'packet' },
];

const buildSetupRows = (stocks) => {
  const byItem = new Map(stocks.map((s) => [s.item, s]));
  const rows = STANDARD_ITEMS.map(({ item, unit }) => {
    const stock = byItem.get(item);
    return {
      item,
      label: displayItemName(item),
      qty: stock ? stock.qty : 0,
      unit: stock ? stock.unit : unit,
    };
  });
  for (const stock of stocks) {
    if (!STANDARD_ITEMS.some((st) => st.item === stock.item)) {
      rows.push({
        item: stock.item,
        label: displayItemName(stock.item),
        qty: stock.qty,
        unit: stock.unit,
      });
    }
  }
  return rows;
};

export default function StockManager({ stocks = [], loaded = false, onToast }) {
  const dispatch = useDispatch();
  const [setupOpen, setSetupOpen] = useState(false);
  const [setupRows, setSetupRows] = useState([]);
  const [setupBusy, setSetupBusy] = useState(false);
  const [setupErr, setSetupErr] = useState('');
  const [addOpen, setAddOpen] = useState(false);
  const [addName, setAddName] = useState('');
  const [addQty, setAddQty] = useState('');
  const [addUnit, setAddUnit] = useState('pcs');
  const [addBusy, setAddBusy] = useState(false);
  const [addErr, setAddErr] = useState('');
  const [removingId, setRemovingId] = useState(null);
  const prevNeedsSetup = useRef(null);

  const needsSetup = loaded && (stocks.length === 0 || stocks.every((s) => Number(s.qty) === 0));

  const openSetup = () => {
    setSetupRows(buildSetupRows(stocks));
    setSetupErr('');
    setSetupOpen(true);
    setAddOpen(false);
  };

  useEffect(() => {
    if (needsSetup && prevNeedsSetup.current !== true) {
      setSetupRows(buildSetupRows(stocks));
      setSetupOpen(true);
    }
    prevNeedsSetup.current = needsSetup;
  }, [needsSetup, stocks]);

  const updateSetupRow = (item, key, value) => {
    setSetupRows((rows) => rows.map((row) => (row.item === item ? { ...row, [key]: value } : row)));
  };

  const submitSetup = async () => {
    const items = setupRows.map((row) => ({
      item: row.item,
      qty: Number(row.qty),
      unit: row.unit,
    }));
    if (items.some((row) => !Number.isFinite(row.qty) || row.qty < 0)) {
      setSetupErr('Enter 0 or more for every quantity');
      return;
    }
    setSetupBusy(true);
    setSetupErr('');
    try {
      await dispatch(saveStockSetup({ items })).unwrap();
      setSetupOpen(false);
      const filled = items.filter((row) => row.qty > 0).length;
      onToast?.({ kind: 'ok', text: `Stock saved: ${filled} item${filled === 1 ? '' : 's'} available in Tikapur Godam` });
    } catch (err) {
      setSetupErr(typeof err === 'string' ? err : 'Could not save stock setup');
    } finally {
      setSetupBusy(false);
    }
  };

  const handleAddNameChange = (value) => {
    setAddName(value);
    const key = value
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '');
    const match = stocks.find((s) => s.item === key);
    if (match) setAddUnit(match.unit);
  };

  const submitAdd = async () => {
    const name = addName.trim();
    if (!name) {
      setAddErr('Enter an item name');
      return;
    }
    const qty = Number(addQty);
    if (!Number.isFinite(qty) || qty <= 0) {
      setAddErr('Quantity must be more than 0');
      return;
    }
    setAddBusy(true);
    setAddErr('');
    try {
      const stock = await dispatch(addStock({ item: name, qty, unit: addUnit })).unwrap();
      onToast?.({
        kind: 'ok',
        text: `Added ${qty} ${stock.unit} ${displayItemName(stock.item)} to the godown`,
      });
      setAddName('');
      setAddQty('');
      setAddErr('');
      setAddOpen(false);
    } catch (err) {
      setAddErr(typeof err === 'string' ? err : 'Could not add supply');
    } finally {
      setAddBusy(false);
    }
  };

  const handleRemove = async (stock) => {
    setRemovingId(stock._id);
    try {
      await dispatch(deleteStock(stock._id)).unwrap();
      onToast?.({ kind: 'ok', text: `Removed ${displayItemName(stock.item)} entry from the godown stock` });
    } catch (err) {
      onToast?.({ kind: 'error', text: typeof err === 'string' ? err : 'Could not remove this stock entry' });
    } finally {
      setRemovingId(null);
    }
  };

  return (
    <div className="stock-manager">
      {needsSetup && !setupOpen && (
        <div className="stock-callout">
          <div>
            <strong>Start this emergency with your real stock</strong>
            <span>
              No stock quantities are set yet. Fill the initial stock form so the dashboard shows what is actually in
              the godown.
            </span>
          </div>
          <button type="button" className="btn btn-primary btn-sm" onClick={openSetup}>
            Set initial stock
          </button>
        </div>
      )}

      <div className="stock-grid">
        {stocks.map((st) => (
          <StockCard
            key={st._id}
            item={st.item}
            qty={st.qty}
            unit={st.unit}
            onRemove={() => handleRemove(st)}
            removing={removingId === st._id}
          />
        ))}
        {stocks.length === 0 && (
          <p className="muted">No stock records yet. Use “Set initial stock” to enter quantities.</p>
        )}
      </div>

      <div className="stock-actions">
        <button type="button" className="btn btn-primary btn-sm" onClick={openSetup}>
          {needsSetup ? 'Set initial stock' : 'Set / correct stock'}
        </button>
        <button
          type="button"
          className="btn btn-outline btn-sm"
          onClick={() => {
            setAddOpen((v) => !v);
            setAddErr('');
            setSetupOpen(false);
          }}
        >
          + Add supply from government
        </button>
      </div>

      {setupOpen && (
        <div className="stock-panel-form card">
          <div className="stock-form-head">
            <div>
              <h3>{needsSetup ? 'Initial stock setup' : 'Set / correct stock quantities'}</h3>
              <p className="muted">
                Enter what is actually in Tikapur Godam. Every confirmed delivery reduces these quantities
                automatically.
              </p>
            </div>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => {
                setSetupOpen(false);
                setSetupErr('');
              }}
            >
              Close
            </button>
          </div>
          {setupErr && <p className="form-err">{setupErr}</p>}
          <div className="stock-form-grid">
            {setupRows.map((row) => (
              <label key={row.item} className="field stock-form-row">
                <span>{row.label}</span>
                <div className="stock-form-inputs">
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={row.qty}
                    onChange={(e) => updateSetupRow(row.item, 'qty', e.target.value)}
                    aria-label={`${row.label} quantity`}
                  />
                  <select
                    value={row.unit}
                    onChange={(e) => updateSetupRow(row.item, 'unit', e.target.value)}
                    aria-label={`${row.label} unit`}
                  >
                    {UNITS.map((u) => (
                      <option key={u} value={u}>
                        {u}
                      </option>
                    ))}
                  </select>
                </div>
              </label>
            ))}
          </div>
          <div className="stock-form-actions">
            <button type="button" className="btn btn-primary btn-sm" onClick={submitSetup} disabled={setupBusy}>
              {setupBusy ? 'Saving...' : 'Save stock quantities'}
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => {
                setSetupOpen(false);
                setSetupErr('');
              }}
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {addOpen && (
        <div className="stock-panel-form card">
          <div className="stock-form-head">
            <div>
              <h3>Add new supply from upper government / donor</h3>
              <p className="muted">
                Add a new item (for example Blanket, Tent or Baby food) or add extra quantity of an existing item. It
                appears on the dashboard and in the Assign item list immediately.
              </p>
            </div>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => {
                setAddOpen(false);
                setAddErr('');
              }}
            >
              Close
            </button>
          </div>
          {addErr && <p className="form-err">{addErr}</p>}
          <div className="stock-add-grid">
            <label className="field">
              <span>Item name</span>
              <input
                type="text"
                list="stock-item-names"
                placeholder="e.g. Blanket"
                value={addName}
                maxLength={40}
                onChange={(e) => handleAddNameChange(e.target.value)}
              />
            </label>
            <datalist id="stock-item-names">
              {stocks.map((s) => (
                <option key={s.item} value={s.item}>
                  {displayItemName(s.item)}
                </option>
              ))}
            </datalist>
            <label className="field">
              <span>Quantity</span>
              <input
                type="number"
                min="1"
                step="any"
                placeholder="e.g. 50"
                value={addQty}
                onChange={(e) => setAddQty(e.target.value)}
              />
            </label>
            <label className="field">
              <span>Unit</span>
              <select value={addUnit} onChange={(e) => setAddUnit(e.target.value)}>
                {UNITS.map((u) => (
                  <option key={u} value={u}>
                    {u}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="stock-form-actions">
            <button type="button" className="btn btn-primary btn-sm" onClick={submitAdd} disabled={addBusy}>
              {addBusy ? 'Adding...' : 'Add to godown stock'}
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => {
                setAddOpen(false);
                setAddErr('');
              }}
            >
              Cancel
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
