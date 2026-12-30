import { useState, useEffect } from 'react';
import { ITEM_NAMES, VULNERABLE_NAMES, NEED_TO_STOCK, displayItemName } from '../i18n/translations';

const FALLBACK_STOCK_ITEMS = ['rice', 'dal', 'water_jar', 'tarpaulin', 'medicine_kit'];

const timeAgo = (dateStr) => {
  if (!dateStr) return '';
  const diff = Date.now() - new Date(dateStr).getTime();
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return `${Math.floor(hrs / 24)}d ago`;
};

export default function NeedCard({ need, volunteers = [], stocks = [], onAssign, busy = false }) {
  const firstNeed = (need.needType && need.needType[0]) || 'rice';
  const suggested = NEED_TO_STOCK[firstNeed] || { item: 'rice', qty: 1 };
  const [open, setOpen] = useState(false);
  const [volunteerId, setVolunteerId] = useState('');
  const [item, setItem] = useState(suggested.item);
  const [qty, setQty] = useState(suggested.qty);
  const [localErr, setLocalErr] = useState('');

  const stockOptions = stocks.length
    ? stocks.map((s) => ({ item: s.item, qty: s.qty, unit: s.unit }))
    : FALLBACK_STOCK_ITEMS.map((it) => ({ item: it, qty: null, unit: '' }));

  // When volunteers finish loading, preselect the first one (Ram)
  useEffect(() => {
    if (!volunteerId && volunteers.length > 0) setVolunteerId(volunteers[0].id);
  }, [volunteers, volunteerId]);

  // If the suggested item is not stocked (or stock was refreshed), move to an available item
  useEffect(() => {
    if (stocks.length === 0) return;
    if (!stocks.some((s) => s.item === item)) {
      const preferred = stocks.find((s) => s.item === suggested.item) || stocks.find((s) => Number(s.qty) > 0) || stocks[0];
      if (preferred) setItem(preferred.item);
    }
  }, [stocks, item, suggested.item]);

  const submitAssign = async () => {
    const vId = volunteerId || (volunteers[0] && volunteers[0].id);
    if (!vId) {
      setLocalErr('No volunteer available');
      return;
    }
    if (!qty || Number(qty) <= 0) {
      setLocalErr('Quantity must be more than 0');
      return;
    }
    setLocalErr('');
    const ok = await onAssign({ needId: need._id, volunteerId: vId, item, qty: Number(qty) });
    if (ok) setOpen(false);
  };

  return (
    <article className={`need-card need-${need.status} urgency-${need.urgency}`}>
      <div className="need-head">
        <div className="need-id">
          <span className="house-id">{need.houseId}</span>
          {need.isSOS && <span className="pill pill-red">SOS</span>}
          {need.urgency === 'high' && <span className="pill pill-red-soft">HIGH PRIORITY</span>}
          {need.urgency === 'medium' && <span className="pill pill-amber-soft">Medium</span>}
          {need.urgency === 'low' && <span className="pill pill-slate">Low</span>}
        </div>
        <span className={`pill status-${need.status}`}>{need.status}</span>
      </div>

      {need.isPotentialDuplicate && (
        <div className="dup-warning">
          Possible duplicate - this house already has an open report. Verify before dispatching.
        </div>
      )}

      <div className="need-tags">
        {(need.needType || []).map((t) => (
          <span key={t} className="chip chip-static">
            {ITEM_NAMES[t] || t}
          </span>
        ))}
      </div>

      <div className="need-meta">
        <span>
          Ward {need.ward}
          {need.tole ? ` · ${need.tole}` : ''}
        </span>
        <span>Family of {need.familySize}</span>
        {need.womanHeaded && <span>Woman-headed</span>}
        {(need.vulnerable || []).map((v) => (
          <span key={v} className="meta-alert">
            {VULNERABLE_NAMES[v] || v}
          </span>
        ))}
      </div>

      <div className="need-foot">
        <div className="need-contact">
          <span>{need.reporterName}</span>
          <a href={`tel:${need.phone}`}>{need.phone}</a>
          {need.contactEmail && <span>{need.contactEmail}</span>}
        </div>
        <span className="need-time">{timeAgo(need.createdAt)}</span>
      </div>

      {need.status === 'pending' && (
        <div className="need-actions">
          {!open ? (
            <button type="button" className="btn btn-primary btn-sm btn-block" onClick={() => setOpen(true)}>
              Assign volunteer
            </button>
          ) : (
            <div className="assign-panel">
              <div className="assign-row">
                <label>
                  Volunteer
                  <select value={volunteerId} onChange={(e) => setVolunteerId(e.target.value)}>
                    {volunteers.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Item
                  <select value={item} onChange={(e) => setItem(e.target.value)}>
                    {stockOptions.map((opt) => (
                      <option key={opt.item} value={opt.item}>
                        {displayItemName(opt.item)}
                        {opt.qty !== null ? ` · ${opt.qty} ${opt.unit} in stock` : ''}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="assign-qty">
                  Qty
                  <input type="number" min="1" value={qty} onChange={(e) => setQty(e.target.value)} />
                </label>
              </div>
              {localErr && <p className="form-err">{localErr}</p>}
              <div className="assign-btns">
                <button type="button" className="btn btn-primary btn-sm" onClick={submitAssign} disabled={busy}>
                  {busy ? 'Assigning...' : 'Confirm assign'}
                </button>
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => setOpen(false)}>
                  Cancel
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {need.status === 'assigned' && <div className="need-note">Volunteer assigned - awaiting OTP delivery confirmation.</div>}
      {need.status === 'delivered' && (
        <div className="need-note note-green">
          Delivered{need.deliveredAt ? ` ${timeAgo(need.deliveredAt)}` : ''} - verified with OTP.
        </div>
      )}
    </article>
  );
}
