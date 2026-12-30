import { useEffect, useRef, useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import socket from '../services/socket';
import { fetchMyTasks, deliverTask } from '../store/slices/distributionSlice';
import MapView from '../components/MapView';
import { ITEM_NAMES, VULNERABLE_NAMES } from '../i18n/translations';

const UNIT_BY_ITEM = {
  rice: 'kg',
  dal: 'kg',
  water_jar: 'pcs',
  tarpaulin: 'pcs',
  medicine_kit: 'packet',
};
const MAX_PROOF_PHOTO_BYTES = 200 * 1024;
const MAX_PROOF_PHOTO_DIMENSION = 2048;

const canvasToJpeg = (canvas, quality) =>
  new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error('Could not compress this photo.'))),
      'image/jpeg',
      quality
    );
  });

const compressPhoto = async (file) => {
  if (!file.type.startsWith('image/')) {
    throw new Error('Choose an image file.');
  }

  let bitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new Error('This image format could not be opened. Try a JPEG, PNG or WebP photo.');
  }

  try {
    let scale = Math.min(1, MAX_PROOF_PHOTO_DIMENSION / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');

    for (let attempt = 0; attempt < 18; attempt += 1) {
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      const context = canvas.getContext('2d');
      if (!context) throw new Error('Photo compression is not available in this browser.');

      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      for (let quality = 0.85; quality >= 0.35; quality -= 0.1) {
        const compressed = await canvasToJpeg(canvas, quality);
        if (compressed.size <= MAX_PROOF_PHOTO_BYTES) {
          return await new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(reader.result);
            reader.onerror = () => reject(new Error('Could not prepare the compressed photo.'));
            reader.readAsDataURL(compressed);
          });
        }
      }

      scale *= 0.8;
    }

    throw new Error('This image could not be compressed below 200 KB. Choose a different photo.');
  } finally {
    bitmap.close();
  }
};

const hasRealLocation = (need) =>
  need &&
  typeof need.lat === 'number' &&
  typeof need.lng === 'number' &&
  Number.isFinite(need.lat) &&
  Number.isFinite(need.lng);

const mapsUrl = (need) => {
  if (hasRealLocation(need)) {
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
  const [forms, setForms] = useState({}); // taskId -> { photo }
  const [busyId, setBusyId] = useState(null);
  const [taskErrors, setTaskErrors] = useState({}); // taskId -> message
  const [flash, setFlash] = useState('');
  const [selectedTaskId, setSelectedTaskId] = useState(null);
  const mapSectionRef = useRef(null);

  useEffect(() => {
    dispatch(fetchMyTasks());
  }, [dispatch]);

  // A new assignment from the control room shows up without refreshing
  useEffect(() => {
    const onNeedUpdated = () => dispatch(fetchMyTasks());
    socket.on('need-updated', onNeedUpdated);
    socket.on('emergency-cleared', onNeedUpdated);
    return () => {
      socket.off('need-updated', onNeedUpdated);
      socket.off('emergency-cleared', onNeedUpdated);
    };
  }, [dispatch]);

  useEffect(() => {
    if (!flash) return undefined;
    const id = setTimeout(() => setFlash(''), 4000);
    return () => clearTimeout(id);
  }, [flash]);

  const active = mine.filter((t) => t.status === 'assigned');
  const done = mine.filter((t) => t.status === 'delivered');
  const shown = tab === 'active' ? active : done;
  const selectedTask = shown.find((t) => t._id === selectedTaskId) || shown[0] || null;
  const selectedNeed = selectedTask?.needId || null;
  const mapNeeds = shown.map((t) => t.needId).filter(Boolean);

  const focusTaskOnMap = (taskId) => {
    setSelectedTaskId(taskId);
    mapSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const setForm = (id, key, value) => setForms((f) => ({ ...f, [id]: { ...(f[id] || { photo: '' }), [key]: value } }));

  const handlePhotoChange = async (taskId, file) => {
    if (!file) {
      setForm(taskId, 'photo', '');
      return;
    }
    setForm(taskId, 'photo', '');
    setTaskErrors((e) => ({ ...e, [taskId]: '' }));
    try {
      setForm(taskId, 'photo', await compressPhoto(file));
    } catch (err) {
      setTaskErrors((e) => ({ ...e, [taskId]: err.message }));
    }
  };

  const handleDeliver = async (task) => {
    const entry = forms[task._id] || { photo: '' };
    if (!entry.photo) {
      setTaskErrors((e) => ({ ...e, [task._id]: 'Add a proof photo before completing this task.' }));
      return;
    }
    setBusyId(task._id);
    setTaskErrors((e) => ({ ...e, [task._id]: '' }));
    try {
      const res = await dispatch(deliverTask({ id: task._id, photoUrl: (entry.photo || '').trim() })).unwrap();
      const hId = (res.needId && res.needId.houseId) || task.needId?.houseId || 'Task';
      setFlash(
        `Completed ${hId}. Godown stock updated. ${
          res.emailSent ? 'Reporter notified by email.' : res.emailMessage
        }`
      );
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
            Open the map, deliver the item, upload a handover photo, and mark the task complete. Every confirmed
            delivery updates the public ledger and the godown stock.
          </p>
        </div>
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

      {mapNeeds.length > 0 && (
        <section className="card volunteer-map-card" ref={mapSectionRef}>
          <div className="block-head">
            <div>
              <h2>Delivery location map</h2>
              <p className="page-sub">
                {selectedNeed ? `Zoomed to ${selectedNeed.houseId}` : 'Report location'} — hover or click the pointer
                for household details.
              </p>
            </div>
          </div>
          {selectedNeed && !hasRealLocation(selectedNeed) && (
            <p className="form-err">
              This report has no GPS saved, so the pointer is only an approximate location near Tikapur. Call the
              household to confirm the house.
            </p>
          )}
          <MapView
            needs={mapNeeds}
            focusNeedId={selectedNeed?._id || null}
            showEmail={false}
            height={400}
          />
        </section>
      )}

      {loading && mine.length === 0 && <p className="muted">Loading your tasks...</p>}
      {error && <p className="form-err">{error}</p>}

      {!loading && shown.length === 0 && (
        <div className="empty-state card">
          <strong>{tab === 'active' ? 'No active tasks right now.' : 'No completed deliveries yet.'}</strong>
          <span>
            {tab === 'active'
              ? 'When the control room assigns you a household, it appears here automatically.'
              : 'Complete an assigned task and it will move here.'}
          </span>
        </div>
      )}

      <div className="task-list">
        {shown.map((task) => {
          const need = task.needId || {};
          const unit = UNIT_BY_ITEM[task.item] || task.unit || 'pcs';
          const high = need.urgency === 'high';
          const form = forms[task._id] || { photo: '' };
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

              <div className={`task-location ${hasRealLocation(need) ? 'task-location-ok' : 'task-location-warn'}`}>
                {hasRealLocation(need) ? (
                  <>
                    <strong>Exact GPS saved:</strong> {need.lat.toFixed(5)}, {need.lng.toFixed(5)}
                  </>
                ) : (
                  <>
                    <strong>No GPS saved.</strong> The map button can only search {need.tole ? `${need.tole}, ` : ''}Ward{' '}
                    {need.ward} near Tikapur — it will not show the exact house. Ask the ward office to confirm the house
                    location by phone before leaving.
                  </>
                )}
              </div>

              <div className="task-actions task-actions-row">
                <button type="button" className="btn btn-outline btn-block" onClick={() => focusTaskOnMap(task._id)}>
                  ⌖ Show on map
                </button>
                <a className="btn btn-outline btn-block" href={mapsUrl(need)} target="_blank" rel="noreferrer">
                  {hasRealLocation(need) ? 'Open Exact Location (Google Maps)' : 'Open Approximate Area (Google Maps)'}
                </a>
              </div>

              {task.status === 'assigned' ? (
                <div className="deliver-box">
                  <div className="deliver-row">
                    <label className="field">
                      <span>Handover photo (required · compressed to max 200 KB)</span>
                      <input
                        type="file"
                        accept="image/*"
                        onChange={(e) => handlePhotoChange(task._id, e.target.files?.[0])}
                      />
                    </label>
                  </div>
                  <p className="muted">Ask the household for permission before taking a photo with the relief goods.</p>
                  {form.photo && <p className="muted">Photo compressed and ready to save.</p>}
                  {form.photo && <img className="delivery-photo-preview" src={form.photo} alt="Selected handover proof" />}
                  {taskErrors[task._id] && <p className="form-err">{taskErrors[task._id]}</p>}
                  <button
                    type="button"
                    className="btn btn-primary btn-block"
                    onClick={() => handleDeliver(task)}
                    disabled={busyId === task._id}
                  >
                    {busyId === task._id ? 'Confirming...' : 'Mark Task Complete'}
                  </button>
                </div>
              ) : (
                <div className="need-note note-green">
                  Delivered {task.deliveredAt ? new Date(task.deliveredAt).toLocaleString() : ''}
                  {task.photoUrl && <img className="delivery-photo-preview" src={task.photoUrl} alt="Handover proof" />}
                </div>
              )}
            </article>
          );
        })}
      </div>
    </div>
  );
}
