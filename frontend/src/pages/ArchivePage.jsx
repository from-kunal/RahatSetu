import { useCallback, useEffect, useMemo, useState } from 'react';
import api from '../services/api';
import socket from '../services/socket';
import { displayItemName } from '../i18n/translations';

const fmtDate = (iso) => {
  if (!iso) return '—';
  try {
    return new Date(iso).toLocaleString('en-GB', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '—';
  }
};

export default function ArchivePage() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [batchFilter, setBatchFilter] = useState('');
  const [itemFilter, setItemFilter] = useState('');

  const load = useCallback(async () => {
    try {
      const res = await api.get('/public/archive');
      setData(res.data);
      setError('');
    } catch (err) {
      setError('Could not load the past deliveries archive. Is the backend running on port 5001?');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
    const id = setInterval(load, 20000);
    const onUpdate = () => load();
    socket.on('emergency-cleared', onUpdate);
    socket.on('need-updated', onUpdate);
    return () => {
      clearInterval(id);
      socket.off('emergency-cleared', onUpdate);
      socket.off('need-updated', onUpdate);
    };
  }, [load]);

  const batches = data?.batches || [];
  const deliveries = data?.deliveries || [];

  const itemOptions = useMemo(
    () => [...new Set(deliveries.map((d) => d.item))].sort(),
    [deliveries]
  );

  const rows = useMemo(
    () =>
      deliveries.filter((d) => {
        if (batchFilter && d.archiveId !== batchFilter) return false;
        if (itemFilter && d.item !== itemFilter) return false;
        if (search && !d.houseId.toLowerCase().includes(search.trim().toLowerCase())) return false;
        return true;
      }),
    [deliveries, batchFilter, itemFilter, search]
  );

  const totalPastHouseholds = batches.reduce((sum, b) => sum + (b.stats?.delivered || 0), 0);

  return (
    <div className="archive-page">
      <div className="page-head">
        <div>
          <span className="eyebrow">Public archive · Open to everyone · No login</span>
          <h1>Past deliveries</h1>
          <p className="page-sub">
            Every delivery from a closed emergency stays on record here. Local people, volunteers and ward staff can
            all check what was delivered, to which house ID, by whom and when. Household names, phone numbers, emails
            and exact home locations are never published.
          </p>
        </div>
        <div className="ledger-updated">
          <span className="pill pill-blue-soft">Permanent record</span>
          <button type="button" className="btn btn-ghost btn-sm" onClick={load}>
            Refresh
          </button>
        </div>
      </div>

      {error && <p className="form-err">{error}</p>}

      <section className="summary-grid archive-summary-grid" aria-label="Archive totals">
        <div className="sum-card sum-blue">
          <span className="sum-label">Past emergencies</span>
          <span className="sum-num">{batches.length}</span>
          <span className="sum-foot">closed &amp; archived</span>
        </div>
        <div className="sum-card sum-green">
          <span className="sum-label">Past deliveries</span>
          <span className="sum-num">{deliveries.length}</span>
          <span className="sum-foot">delivery records kept</span>
        </div>
        <div className="sum-card sum-amber">
          <span className="sum-label">Households served</span>
          <span className="sum-num">{totalPastHouseholds}</span>
          <span className="sum-foot">across all past emergencies</span>
        </div>
      </section>

      <section className="section-block">
        <div className="block-head">
          <h2>Closed emergencies</h2>
          <span className="muted">Archived when the ward admin clears the dashboard</span>
        </div>
        {batches.length > 0 ? (
          <div className="archive-batch-grid">
            {batches.map((b) => (
              <div key={b.id} className="card archive-batch-card">
                <div className="archive-batch-top">
                  <h3>{b.name}</h3>
                  <span className="pill pill-slate">Closed {fmtDate(b.closedAt)}</span>
                </div>
                <div className="archive-batch-stats">
                  <span>
                    <strong>{b.stats?.delivered || 0}</strong> / {b.stats?.totalNeeds || 0} households delivered
                  </span>
                  <span>
                    <strong>{b.stats?.deliveries || 0}</strong> delivery records
                  </span>
                  <span>
                    <strong>{(b.stats?.pending || 0) + (b.stats?.assigned || 0)}</strong> open at close
                  </span>
                </div>
                {(b.stats?.stockSnapshot || []).some((s) => Number(s.qty) > 0) && (
                  <p className="archive-batch-snap">
                    Stock remaining when closed:{' '}
                    {(b.stats.stockSnapshot || [])
                      .filter((s) => Number(s.qty) > 0)
                      .map((s) => `${s.qty} ${s.unit} ${displayItemName(s.item)}`)
                      .join(', ')}
                  </p>
                )}
              </div>
            ))}
          </div>
        ) : (
          <div className="empty-state card">
            <strong>{loading ? 'Loading archive...' : 'No past emergencies archived yet.'}</strong>
            <span>
              When the ward admin clears the dashboard for a new emergency, old delivery records move here and stay
              visible to everyone.
            </span>
          </div>
        )}
      </section>

      <section className="section-block">
        <div className="block-head">
          <h2>All past delivery records</h2>
          <div className="ledger-filters">
            <input
              type="search"
              placeholder="Search house ID (TIK-060)"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              aria-label="Search archived deliveries by house ID"
            />
            <select value={batchFilter} onChange={(e) => setBatchFilter(e.target.value)} aria-label="Filter by emergency">
              <option value="">All emergencies</option>
              {batches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
            <select value={itemFilter} onChange={(e) => setItemFilter(e.target.value)} aria-label="Filter by item">
              <option value="">All items</option>
              {itemOptions.map((item) => (
                <option key={item} value={item}>
                  {displayItemName(item)}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="card table-card">
          <div className="table-scroll">
            <table className="ledger-table">
              <thead>
                <tr>
                  <th>Emergency</th>
                  <th>House ID</th>
                  <th>Ward</th>
                  <th>Item delivered</th>
                  <th>Quantity</th>
                  <th>Delivered by</th>
                  <th>Delivered at</th>
                  <th>Photo proof</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((d, index) => (
                  <tr key={`${d.archiveId}-${d.houseId}-${d.item}-${index}`}>
                    <td>{d.archiveName}</td>
                    <td>
                      <span className="house-id">{d.houseId}</span>
                    </td>
                    <td>{d.ward ? `Ward ${d.ward}` : '—'}</td>
                    <td>{displayItemName(d.item)}</td>
                    <td>
                      <strong>
                        {d.qty} {d.unit}
                      </strong>
                    </td>
                    <td>{d.deliveredBy}</td>
                    <td>{fmtDate(d.deliveredAt)}</td>
                    <td>{d.photoProof ? 'Attached (private)' : 'Not attached'}</td>
                  </tr>
                ))}
                {rows.length === 0 && (
                  <tr>
                    <td colSpan={8} className="table-empty">
                      {loading ? 'Loading archive...' : 'No past delivery records match this filter.'}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <div className="table-foot">
            Showing {rows.length} of {deliveries.length} archived deliveries · Names, phone numbers, emails, exact home
            locations and photo-proof files are never published.
          </div>
        </div>
      </section>
    </div>
  );
}
