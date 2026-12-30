import { useState } from 'react';
import api, { apiError } from '../services/api';

export default function ClearDashboardPanel({ summary, onCleared }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const submit = async () => {
    setBusy(true);
    setError('');
    try {
      const { data } = await api.post('/dashboard/clear', { name: name.trim() });
      setOpen(false);
      setName('');
      onCleared(data);
    } catch (err) {
      setError(apiError(err, 'Could not clear the dashboard'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <button
        type="button"
        className="btn btn-outline btn-sm"
        onClick={() => {
          setError('');
          setOpen(true);
        }}
      >
        Clear dashboard
      </button>

      {open && (
        <div
          className="ledger-modal-overlay"
          onClick={(e) => {
            if (e.target === e.currentTarget && !busy) setOpen(false);
          }}
        >
          <div className="ledger-modal ledger-modal-sm" role="dialog" aria-modal="true" aria-labelledby="clear-dash-title">
            <div className="ledger-modal-head">
              <div>
                <span className="eyebrow">Admin action · Emergency reset</span>
                <h2 id="clear-dash-title">Clear dashboard &amp; start fresh?</h2>
              </div>
              <button
                type="button"
                className="ledger-modal-close"
                onClick={() => setOpen(false)}
                disabled={busy}
                aria-label="Close"
              >
                &times;
              </button>
            </div>

            <div className="archive-warning">
              <strong>Old data is kept, not deleted.</strong>
              <span>
                Current requests ({summary?.total ?? 0}), delivered households ({summary?.delivered ?? 0}) and stock
                values are moved to the public <b>Past Deliveries</b> archive. The live dashboard then starts empty:
                new reports get fresh house IDs and you will enter the new initial stock.
              </span>
            </div>

            <label className="field">
              <span>Name this past emergency (optional)</span>
              <input
                type="text"
                maxLength={80}
                placeholder="e.g. Mohana Flood · December 2026"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </label>

            {error && <p className="form-err">{error}</p>}

            <div className="stock-form-actions">
              <button type="button" className="btn btn-primary btn-sm" onClick={submit} disabled={busy}>
                {busy ? 'Archiving...' : 'Archive old data & clear dashboard'}
              </button>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setOpen(false)} disabled={busy}>
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
