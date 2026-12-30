import { useCallback, useEffect, useMemo, useState } from 'react';
import api from '../services/api';
import socket from '../services/socket';
import { ITEM_NAMES } from '../i18n/translations';

const fmtDate = (iso) => {
  if (!iso) return '—';
  try {
    return new Date(iso).toLocaleString('en-GB', {
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '—';
  }
};

const itemLabel = (item) => ITEM_NAMES[item] || item;

const deliverySummary = (need) => {
  const deliveries = need.deliveries || [];
  if (!deliveries.length) return '—';
  return deliveries.map((d) => `${d.qty} ${d.unit} ${itemLabel(d.item)}`).join(', ');
};

const deliveredBySummary = (need) => {
  const deliveries = need.deliveries || [];
  const deliveredNames = [
    ...new Set(deliveries.filter((d) => d.status === 'delivered').map((d) => d.deliveredBy).filter(Boolean)),
  ];
  if (deliveredNames.length) return deliveredNames.join(', ');
  const assignedNames = [...new Set(deliveries.map((d) => d.deliveredBy).filter(Boolean))];
  if (assignedNames.length) return `Assigned: ${assignedNames.join(', ')}`;
  return '—';
};

export default function TransparencyPage() {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState('');
  const [wardFilter, setWardFilter] = useState('');
  const [search, setSearch] = useState('');
  const [selectedHouseId, setSelectedHouseId] = useState(null);

  const load = useCallback(async () => {
    try {
      const res = await api.get('/public/transparency');
      setData(res.data);
      setError('');
    } catch (err) {
      setError('Could not load the public ledger. Is the backend running on port 5001?');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
    const id = setInterval(load, 20000);
    const onUpdate = () => load();
    socket.on('need-updated', onUpdate);
    socket.on('new-need', onUpdate);
    socket.on('stock-updated', onUpdate);
    socket.on('emergency-cleared', onUpdate);
    return () => {
      clearInterval(id);
      socket.off('need-updated', onUpdate);
      socket.off('new-need', onUpdate);
      socket.off('stock-updated', onUpdate);
      socket.off('emergency-cleared', onUpdate);
    };
  }, [load]);

  useEffect(() => {
    if (!selectedHouseId) return undefined;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') setSelectedHouseId(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selectedHouseId]);

  const totals = data?.totals || { total: 0, delivered: 0, pending: 0, assigned: 0, servedPercent: 0 };
  const wards = data?.wards || [];
  const stockUsed = data?.stockUsed || [];
  const stockRemaining = data?.stockRemaining || [];

  const rows = useMemo(() => {
    const list = data?.needs || [];
    return list.filter((n) => {
      if (statusFilter && n.status !== statusFilter) return false;
      if (wardFilter && n.ward !== Number(wardFilter)) return false;
      if (search && !n.houseId.toLowerCase().includes(search.trim().toLowerCase())) return false;
      return true;
    });
  }, [data, statusFilter, wardFilter, search]);

  const selectedNeed = useMemo(
    () => (data?.needs || []).find((n) => n.houseId === selectedHouseId) || null,
    [data, selectedHouseId]
  );

  return (
    <div className="transparency-page">
      <div className="page-head">
        <div>
          <span className="eyebrow">Public relief ledger · Open to everyone · No login</span>
          <h1>Transparency</h1>
          <p className="page-sub">
            Every household that asked for help and what happened next. See what was delivered, who delivered it
            and when. No names, no phone numbers, no home locations - only house ID, ward, need, status and
            delivery details. Anyone in Tikapur can check it.
          </p>
        </div>
        <div className="ledger-updated">
          <span className="pill pill-green">
            <span className="live-dot dot-green" /> Live
          </span>
          <span className="muted">
            Last updated {data?.generatedAt ? fmtDate(data.generatedAt) : '—'}
          </span>
          <button type="button" className="btn btn-ghost btn-sm" onClick={load}>
            Refresh
          </button>
        </div>
      </div>

      {error && <p className="form-err">{error}</p>}

      <section className="summary-grid" aria-label="Relief totals">
        <div className="sum-card sum-green">
          <span className="sum-label">Households served</span>
          <span className="sum-num">
            {totals.delivered}
            <small>/{totals.total}</small>
          </span>
          <span className="sum-foot">{totals.servedPercent}% of all requests</span>
        </div>
        <div className="sum-card sum-red">
          <span className="sum-label">Pending</span>
          <span className="sum-num">{totals.pending}</span>
          <span className="sum-foot">not yet assigned</span>
        </div>
        <div className="sum-card sum-amber">
          <span className="sum-label">Assigned</span>
          <span className="sum-num">{totals.assigned}</span>
          <span className="sum-foot">volunteer on the way</span>
        </div>
        <div className="sum-card sum-blue">
          <span className="sum-label">Delivered</span>
          <span className="sum-num">{totals.delivered}</span>
          <span className="sum-foot">OTP-verified handovers</span>
        </div>
      </section>

      <section className="section-block">
        <div className="block-head">
          <h2>Ward progress</h2>
          <span className="muted">Delivered vs total reported</span>
        </div>
        <div className="ward-progress-grid">
          {wards.map((w) => (
            <div key={w.ward} className="card ward-progress-card">
              <div className="ward-progress-top">
                <h3>Ward {w.ward}</h3>
                <span className="ward-progress-num">
                  {w.delivered}/{w.total} served
                </span>
              </div>
              <div className="bar bar-lg">
                <div className="bar-fill bar-green" style={{ width: `${w.servedPercent}%` }} />
              </div>
              <div className="ward-progress-meta">
                <span>{w.servedPercent}% complete</span>
                <span>
                  {w.assigned} assigned · {w.pending} pending
                </span>
              </div>
            </div>
          ))}
          {wards.length === 0 && !loading && <p className="muted">No requests recorded yet.</p>}
        </div>
      </section>

      <section className="section-block">
        <div className="block-head">
          <h2>Where the relief went</h2>
          <span className="muted">Stock used = sum of OTP-confirmed deliveries</span>
        </div>
        <div className="stock-two">
          <div className="card stock-panel">
            <h3>Stock used (delivered)</h3>
            <ul className="stock-list">
              {stockUsed.map((s) => (
                <li key={s.item}>
                  <span>{itemLabel(s.item)}</span>
                  <strong>
                    {s.qty} {s.unit} distributed
                  </strong>
                </li>
              ))}
              {stockUsed.length === 0 && <li className="muted">Nothing delivered yet.</li>}
            </ul>
          </div>
          <div className="card stock-panel">
            <h3>Remaining in Tikapur Godam</h3>
            <ul className="stock-list">
              {stockRemaining.map((s) => (
                <li key={s.item}>
                  <span>{itemLabel(s.item)}</span>
                  <strong>
                    {s.qty} {s.unit} left
                  </strong>
                </li>
              ))}
              {stockRemaining.length === 0 && <li className="muted">No stock recorded.</li>}
            </ul>
          </div>
        </div>
      </section>

      <section className="section-block">
        <div className="block-head">
          <h2>Household ledger</h2>
          <div className="ledger-filters">
            <input
              type="search"
              placeholder="Search house ID (TIK-061)"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              aria-label="Search by house ID"
            />
            <select value={wardFilter} onChange={(e) => setWardFilter(e.target.value)} aria-label="Filter by ward">
              <option value="">All wards</option>
              <option value="6">Ward 6</option>
              <option value="7">Ward 7</option>
            </select>
            <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} aria-label="Filter by status">
              <option value="">All status</option>
              <option value="pending">Pending</option>
              <option value="assigned">Assigned</option>
              <option value="delivered">Delivered</option>
            </select>
          </div>
        </div>

        <div className="card table-card">
          <div className="table-scroll">
            <table className="ledger-table">
              <thead>
                <tr>
                  <th>House ID</th>
                  <th>Ward</th>
                  <th>Need</th>
                  <th>Delivered items</th>
                  <th>Delivered by</th>
                  <th>Delivered at</th>
                  <th>Status</th>
                  <th aria-label="Details" />
                </tr>
              </thead>
              <tbody>
                {rows.map((n, index) => (
                  <tr
                    key={`${n.houseId}-${index}`}
                    className={`ledger-row-clickable${n.status === 'delivered' ? ' ledger-row-delivered' : ''}`}
                    tabIndex={0}
                    role="button"
                    aria-label={`View delivery details for ${n.houseId}`}
                    onClick={() => setSelectedHouseId(n.houseId)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        setSelectedHouseId(n.houseId);
                      }
                    }}
                  >
                    <td>
                      <span className="house-id">{n.houseId}</span>
                    </td>
                    <td>Ward {n.ward}</td>
                    <td>{(n.needType || []).map((t) => itemLabel(t)).join(', ')}</td>
                    <td className="ledger-items-cell">{deliverySummary(n)}</td>
                    <td>{deliveredBySummary(n)}</td>
                    <td>{fmtDate(n.deliveredAt)}</td>
                    <td>
                      <span className={`pill status-${n.status}`}>{n.status}</span>
                    </td>
                    <td className="ledger-view-cell">
                      <span className="ledger-view-btn" aria-hidden="true">
                        View details &rsaquo;
                      </span>
                    </td>
                  </tr>
                ))}
                {rows.length === 0 && (
                  <tr>
                    <td colSpan={8} className="table-empty">
                      {loading ? 'Loading ledger...' : 'No households match this filter.'}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <div className="table-foot">
            Showing {rows.length} of {totals.total} households · Click any row to see full delivery details. Household
            names, phone numbers, emails and exact home locations are never published.
          </div>
        </div>
      </section>

      {selectedNeed && (
        <div
          className="ledger-modal-overlay"
          onClick={(e) => {
            if (e.target === e.currentTarget) setSelectedHouseId(null);
          }}
        >
          <div className="ledger-modal" role="dialog" aria-modal="true" aria-labelledby="ledger-modal-title">
            <div className="ledger-modal-head">
              <div>
                <span className="eyebrow">Household relief record · Public view</span>
                <h2 id="ledger-modal-title">
                  {selectedNeed.houseId} · Ward {selectedNeed.ward}
                </h2>
              </div>
              <button
                type="button"
                className="ledger-modal-close"
                onClick={() => setSelectedHouseId(null)}
                aria-label="Close details"
              >
                &times;
              </button>
            </div>

            <div className="ledger-modal-meta">
              <div>
                <span>Status</span>
                <strong>
                  <span className={`pill status-${selectedNeed.status}`}>{selectedNeed.status}</span>
                </strong>
              </div>
              <div>
                <span>Requested at</span>
                <strong>{fmtDate(selectedNeed.createdAt)}</strong>
              </div>
              <div>
                <span>Delivered at</span>
                <strong>{fmtDate(selectedNeed.deliveredAt)}</strong>
              </div>
            </div>

            <div className="ledger-modal-block">
              <h3>Requested needs</h3>
              <div className="ledger-need-tags">
                {(selectedNeed.needType || []).map((t) => (
                  <span key={t} className="pill">
                    {itemLabel(t)}
                  </span>
                ))}
                {(selectedNeed.needType || []).length === 0 && <span className="muted">—</span>}
              </div>
            </div>

            <div className="ledger-modal-block">
              <h3>Delivery details</h3>
              {(selectedNeed.deliveries || []).length === 0 ? (
                <p className="muted">No volunteer has been assigned or delivered relief for this household yet.</p>
              ) : (
                <div className="ledger-delivery-list">
                  {(selectedNeed.deliveries || []).map((d, index) => (
                    <div key={`${d.item}-${index}`} className="ledger-delivery-card">
                      <div className="ledger-delivery-top">
                        <strong>
                          {d.qty} {d.unit} · {itemLabel(d.item)}
                        </strong>
                        <span className={`pill status-${d.status}`}>{d.status}</span>
                      </div>
                      <dl className="ledger-delivery-info">
                        <div>
                          <dt>{d.status === 'delivered' ? 'Delivered by' : 'Assigned volunteer'}</dt>
                          <dd>{d.deliveredBy || 'Volunteer'}</dd>
                        </div>
                        <div>
                          <dt>Delivered time</dt>
                          <dd>{d.status === 'delivered' ? fmtDate(d.deliveredAt) : 'Not yet delivered'}</dd>
                        </div>
                        <div>
                          <dt>Photo proof</dt>
                          <dd>{d.status === 'delivered' ? (d.photoProof ? 'Attached (private)' : 'Not attached') : 'Available after delivery'}</dd>
                        </div>
                      </dl>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <p className="ledger-modal-privacy">
              Privacy: this public record shows only House ID, ward, requested needs, status, delivered items,
              delivering volunteer name and delivery time. Household names, phone numbers, emails, exact home
              locations and photo-proof files are never shown publicly.
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
