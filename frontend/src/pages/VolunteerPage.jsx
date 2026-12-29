import { useEffect, useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import socket from '../services/socket';
import { fetchMyTasks, deliverTask } from '../store/slices/distributionSlice';
import { ITEM_NAMES, VULNERABLE_NAMES } from '../i18n/translations';

const UNIT_BY_ITEM = {
  rice: 'kg',
  dal: 'kg',
  water_jar: 'pcs',
  tarpaulin: 'pcs',
  medicine_kit: 'packet',
};

const mapsUrl = (need) => {
  if (need && typeof need.lat === 'number' && typeof need.lng === 'number') {
    return `https://www.google.com/maps/search/?api=1&query=${need.lat},${need.lng}`;
  }
  const q = encodeURIComponent(`${(need && need.tole) || ''} Ward ${(need && need.ward) || ''} Tikapur, Kailali`);
  return `https://www.google.com/maps/search/?api=1&query=${q}`;
};

const priorityLine = (need) => {
  if (!need) return '';
  const tags = [];
  if (need.isSOS) tags.push('SOS');
  if (need.womanHeaded) tags.push('Woman-headed');
  (need.vulnerable || []).forEach((v) => tags.push(VULNERABLE_NAMES[v] || v));
  if (need.urgency === 'high') return `PRIORITY: ${tags.length ? tags.join(' + ') : 'High urgency'}`;
  if (need.urgency === 'medium') return `Medium priority${tags.length ? `: ${tags.join(' + ')}` : ''}`;
  return 'Standard priority';
};

export default function VolunteerPage() {
  const dispatch = useDispatch();
  const { user } = useSelector((s) => s.auth);
  const { mine, loading, error } = useSelector((s) => s.distribution);

  const [tab, setTab] = useState('active');
  const [forms, setForms] = useState({}); // taskId -> { otp, photo }
  const [busyId, setBusyId] = useState(null);
  const [taskErrors, setTaskErrors] = useState({}); // taskId -> message
  const [flash, setFlash] = useState('');

  useEffect(() => {
    dispatch(fetchMyTasks());
  }, [dispatch]);

  // A new assignment from the control room shows up without refreshing
  useEffect(() => {
    const onNeedUpdated = () => dispatch(fetchMyTasks());
    socket.on('need-updated', onNeedUpdated);
    return () => socket.off('need-updated', onNeedUpdated);
  }, [dispatch]);

  useEffect(() => {
    if (!flash) return undefined;
    const id = setTimeout(() => setFlash(''), 4000);
    return () => clearTimeout(id);
  }, [flash]);

  const active = mine.filter((t) => t.status === 'assigned');
  const done = mine.filter((t) => t.status === 'delivered');
  const shown = tab === 'active' ? active : done;

  const setForm = (id, key, value) => setForms((f) => ({ ...f, [id]: { ...(f[id] || { otp: '', photo: '' }), [key]: value } }));

  const handleDeliver = async (task) => {
    const entry = forms[task._id] || { otp: '', photo: '' };
    const otp = String(entry.otp || '').trim();
    if (!otp) {
      setTaskErrors((e) => ({ ...e, [task._id]: 'Enter the 4-digit OTP given by the household (demo: 1234)' }));
      return;
    }
    setBusyId(task._id);
    setTaskErrors((e) => ({ ...e, [task._id]: '' }));
    try {
      const res = await dispatch(deliverTask({ id: task._id, otp, photoUrl: (entry.photo || '').trim() })).unwrap();
      const hId = (res.needId && res.needId.houseId) || task.needId?.houseId || 'Task';
      setFlash(`Delivered ${hId} - verified with OTP. Godown stock updated.`);
      setTab('done');
    } catch (err) {
      setTaskErrors((e) => ({ ...e, [task._id]: typeof err === 'string' ? err : 'Could not mark delivered' }));
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="volunteer-page">
      <div className="page-head">
        <div>
          <span className="eyebrow">Red Cross volunteer · {user?.name}</span>
          <h1>My delivery tasks</h1>
          <p className="page-sub">
            Open the map, deliver the item, and close the task with the household's 4-digit OTP. Every confirmed
            delivery updates the public ledger and the godown stock.
          </p>
        </div>
        <span className="pill pill-blue-soft">Demo OTP: 1234</span>
      </div>

      {flash && (
        <div className="toast toast-ok" role="status">
          {flash}
        </div>
      )}

      <div className="tabs" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'active'}
          className={`tab ${tab === 'active' ? 'active' : ''}`}
          onClick={() => setTab('active')}
        >
          Active tasks <span className="tab-count">{active.length}</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'done'}
          className={`tab ${tab === 'done' ? 'active' : ''}`}
          onClick={() => setTab('done')}
        >
          Completed <span className="tab-count">{done.length}</span>
        </button>
      </div>

      {loading && mine.length === 0 && <p className="muted">Loading your tasks...</p>}
      {error && <p className="form-err">{error}</p>}

      {!loading && shown.length === 0 && (
        <div className="empty-state card">
          <strong>{tab === 'active' ? 'No active tasks right now.' : 'No completed deliveries yet.'}</strong>
          <span>
            {tab === 'active'
              ? 'When the control room assigns you a household, it appears here automatically.'
              : 'Deliver a task with the household OTP and it will move here.'}
          </span>
        </div>
      )}

      <div className="task-list">
        {shown.map((task) => {
          const need = task.needId || {};
          const unit = UNIT_BY_ITEM[task.item] || 'pcs';
          const high = need.urgency === 'high';
          const form = forms[task._id] || { otp: '', photo: '' };
          return (
            <article key={task._id} className={`task-card card ${task.status === 'delivered' ? 'task-done' : ''} ${high ? 'task-high' : ''}`}>
              <div className="task-head">
                <div className="need-id">
                  <span className="house-id">{need.houseId || '—'}</span>
                  {high && <span className="pill pill-red">HIGH PRIORITY</span>}
                  {need.isSOS && <span className="pill pill-red-soft">SOS</span>}
                </div>
                <span className={`pill status-${task.status}`}>{task.status}</span>
              </div>

              <h3 className="task-title">
                Deliver {task.qty} {unit} {ITEM_NAMES[task.item] || task.item}
              </h3>
              <p className={`task-priority ${high ? 'txt-red' : ''}`}>{priorityLine(need)}</p>

              <div className="task-details">
                <span>
                  Ward {need.ward}
                  {need.tole ? ` · ${need.tole}` : ''}
                </span>
                <span>Family of {need.familySize}</span>
                <span>Needs: {(need.needType || []).map((t) => ITEM_NAMES[t] || t).join(', ')}</span>
              </div>

              <div className="task-contact">
                <span>{need.reporterName}</span>
                {need.phone && <a href={`tel:${need.phone}`}>{need.phone}</a>}
              </div>

              <div className="task-actions">
                <a className="btn btn-outline btn-block" href={mapsUrl(need)} target="_blank" rel="noreferrer">
                  Open Map (Google Maps)
                </a>
              </div>

              {task.status === 'assigned' ? (
                <div className="deliver-box">
                  <div className="deliver-row">
                    <label className="field">
                      <span>Household OTP</span>
                      <input
                        type="text"
                        inputMode="numeric"
                        maxLength={4}
                        placeholder="1234"
                        value={form.otp}
                        onChange={(e) => setForm(task._id, 'otp', e.target.value)}
                      />
                    </label>
                    <label className="field">
                      <span>Photo proof URL (optional)</span>
                      <input
                        type="url"
                        placeholder="https://... photo of handover"
                        value={form.photo}
                        onChange={(e) => setForm(task._id, 'photo', e.target.value)}
                      />
                    </label>
                  </div>
                  {taskErrors[task._id] && <p className="form-err">{taskErrors[task._id]}</p>}
                  <button
                    type="button"
                    className="btn btn-primary btn-block"
                    onClick={() => handleDeliver(task)}
                    disabled={busyId === task._id}
                  >
                    {busyId === task._id ? 'Confirming...' : 'Mark Delivered'}
                  </button>
                </div>
              ) : (
                <div className="need-note note-green">
                  Delivered {task.deliveredAt ? new Date(task.deliveredAt).toLocaleString() : ''}
                  {task.photoUrl ? (
                    <>
                      {' · '}
                      <a href={task.photoUrl} target="_blank" rel="noreferrer">
                        Photo proof
                      </a>
                    </>
                  ) : null}
                </div>
              )}
            </article>
          );
        })}
      </div>
    </div>
  );
}
