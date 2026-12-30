import { useCallback, useEffect, useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { labels, LANGS, ITEM_NAMES, TOLE_SUGGESTIONS } from '../i18n/translations';
import { createNeed } from '../store/slices/needsSlice';
import api from '../services/api';

const NEED_OPTIONS = ['rice', 'dal', 'water', 'medicine', 'tarpaulin', 'shelter'];
const VULN_OPTIONS = ['elderly', 'disabled', 'pregnant', 'child', 'chronic_ill'];
const FAMILY_SIZES = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
const WARDS = [6, 7];

// Small English captions under the localized labels so any responder can use the form
const EN = {
  houseId: 'House ID',
  name: 'Name',
  phone: 'Phone',
  ward: 'Ward',
  tole: 'Tole',
  family: 'Family size',
  needsLabel: 'What do you need?',
  vulnerableLabel: 'Household situation',
  womanHeaded: 'Woman-headed',
  elderly: 'Elderly',
  disabled: 'Disabled',
  pregnant: 'Pregnant',
  child: 'Child',
  chronic_ill: 'Chronic ill',
  sos: 'Urgent SOS',
  gps: 'Get GPS',
  submit: 'Submit',
};

const estimateUrgency = (f) => {
  if (f.isSOS || f.vulnerable.length > 0 || f.womanHeaded) return 'high';
  if (f.familySize >= 5 || f.needType.includes('medicine') || f.needType.includes('water')) return 'medium';
  return 'low';
};

const bumpHouseId = (id) => {
  const m = /^TIK-(\d+)$/i.exec(String(id || ''));
  if (!m) return id;
  return `TIK-${String(parseInt(m[1], 10) + 1).padStart(3, '0')}`;
};

const EMPTY_FORM = {
  name: '',
  phone: '',
  email: '',
  ward: 6,
  tole: '',
  familySize: 4,
  womanHeaded: false,
  vulnerable: [],
  needType: [],
  isSOS: false,
};

export default function ReportPage() {
  const dispatch = useDispatch();
  const queueLen = useSelector((s) => {
    const userId = s.auth.user && (s.auth.user.id || s.auth.user._id);
    return s.offline.queue.filter((item) => !item.ownerId || item.ownerId === userId).length;
  });
  const lastSync = useSelector((s) => s.offline.lastSync);

  const [lang, setLang] = useState('ne');
  const t = labels[lang];

  const [houseId, setHouseId] = useState('TIK-061');
  const [form, setForm] = useState(EMPTY_FORM);
  const [coords, setCoords] = useState({ lat: null, lng: null });
  const [gpsState, setGpsState] = useState('idle'); // idle | getting | done | fail
  const [gpsError, setGpsError] = useState('');
  const [gpsAccuracy, setGpsAccuracy] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState(null); // { offline, houseId, urgency, isPotentialDuplicate }
  const [isOnline, setIsOnline] = useState(typeof navigator === 'undefined' ? true : navigator.onLine);

  useEffect(() => {
    if (!result?.offline || !result.clientRequestId || !lastSync?.syncedReports) return;
    const synced = lastSync.syncedReports.find((entry) => entry.clientRequestId === result.clientRequestId);
    if (synced) {
      setResult((current) =>
        current?.offline && current.clientRequestId === synced.clientRequestId
          ? {
              ...current,
              offline: false,
              houseId: synced.houseId,
            }
          : current
      );
    }
  }, [lastSync, result]);

  const loadNextHouseId = useCallback(() => {
    api
      .get('/public/next-house-id')
      .then((res) => setHouseId(res.data.houseId))
      .catch(() => {});
  }, []);

  useEffect(() => {
    loadNextHouseId();
    const on = () => {
      setIsOnline(true);
      loadNextHouseId();
    };
    const off = () => setIsOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
    };
  }, [loadNextHouseId]);

  // After the offline queue finishes syncing, the server's next house ID has moved on
  useEffect(() => {
    if (lastSync && lastSync.synced > 0) loadNextHouseId();
  }, [lastSync, loadNextHouseId]);

  const setField = (key, value) => setForm((f) => ({ ...f, [key]: value }));

  const toggleNeed = (type) =>
    setForm((f) => ({
      ...f,
      needType: f.needType.includes(type) ? f.needType.filter((x) => x !== type) : [...f.needType, type],
    }));

  const toggleVuln = (key) =>
    setForm((f) => ({
      ...f,
      vulnerable: f.vulnerable.includes(key) ? f.vulnerable.filter((x) => x !== key) : [...f.vulnerable, key],
    }));

  const describeGeoError = (err) => {
    if (!err) return 'Location could not be read.';
    if (err.code === 1) {
      return 'Location permission is blocked. Open the browser site settings (lock/tune icon near the address bar), allow Location, then try again.';
    }
    if (err.code === 2) {
      return 'Location is unavailable. Turn on Windows Location Services / device GPS, connect Wi-Fi, then try again.';
    }
    if (err.code === 3) {
      return 'Location timed out. Move near a window or try again.';
    }
    return err.message || 'Location could not be read.';
  };

  const requestPosition = (options) =>
    new Promise((resolve, reject) => navigator.geolocation.getCurrentPosition(resolve, reject, options));

  const getGps = async () => {
    if (!('geolocation' in navigator)) {
      setGpsState('fail');
      setGpsError('This browser does not support location.');
      return;
    }
    if (typeof window !== 'undefined' && window.isSecureContext === false) {
      setGpsState('fail');
      setGpsError('Location needs HTTPS or localhost. Open the app at http://localhost:5173 or use HTTPS.');
      return;
    }
    setGpsState('getting');
    setGpsError('');
    setGpsAccuracy(null);
    try {
      let pos;
      try {
        pos = await requestPosition({ enableHighAccuracy: true, timeout: 10000, maximumAge: 0 });
      } catch (firstErr) {
        // A desktop/laptop often has no GPS; retry with network/Wi-Fi location unless permission was denied.
        if (firstErr && firstErr.code === 1) throw firstErr;
        pos = await requestPosition({ enableHighAccuracy: false, timeout: 15000, maximumAge: 0 });
      }
      const accuracy = Number(pos.coords.accuracy);
      setCoords({ lat: Number(pos.coords.latitude.toFixed(5)), lng: Number(pos.coords.longitude.toFixed(5)) });
      setGpsAccuracy(Number.isFinite(accuracy) ? Math.round(accuracy) : null);
      setGpsState('done');
    } catch (err) {
      setGpsState('fail');
      setGpsError(describeGeoError(err));
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    if (!form.name.trim()) return setError(t.errName);
    if (!form.phone.trim()) return setError(t.errPhone);
    if (form.needType.length === 0) return setError(t.errNeed);

    const payload = {
      houseId,
      provisionalHouseId: true,
      clientRequestId: `report-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      reporterName: form.name.trim(),
      phone: form.phone.trim(),
      contactEmail: form.email.trim().toLowerCase(),
      ward: form.ward,
      tole: form.tole.trim(),
      familySize: form.familySize,
      womanHeaded: form.womanHeaded,
      vulnerable: form.vulnerable,
      needType: form.needType,
      isSOS: form.isSOS,
      lat: coords.lat,
      lng: coords.lng,
    };

    setSubmitting(true);
    try {
      const res = await dispatch(createNeed(payload)).unwrap();
      if (res.offline) {
        setResult({
          offline: true,
          houseId,
          urgency: estimateUrgency(form),
          isPotentialDuplicate: false,
          clientRequestId: payload.clientRequestId,
        });
      } else {
        setResult({
          offline: false,
          houseId: res.need.houseId,
          urgency: res.need.urgency,
          isPotentialDuplicate: res.need.isPotentialDuplicate,
          clientRequestId: payload.clientRequestId,
        });
      }
      setForm(EMPTY_FORM);
      setCoords({ lat: null, lng: null });
      setGpsState('idle');
      setGpsError('');
      setGpsAccuracy(null);
      // Offline IDs are provisional until the server accepts the queued report.
      // Online: ask the server for the next preview ID.
      if (res.offline) setHouseId((id) => bumpHouseId(id));
      else loadNextHouseId();
    } catch (err) {
      setError(typeof err === 'string' ? err : 'Could not submit. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  const priorityLabel = (u) => (u === 'high' ? t.priorityHigh : u === 'medium' ? t.priorityMed : t.priorityLow);

  return (
    <div className="report-page">
      <div className="report-top">
        <div>
          <span className="eyebrow">Citizen report · Login required</span>
          <h1>{t.title}</h1>
          <p className="report-sub">{t.subtitle}</p>
        </div>
        <div className="report-controls">
          <div className="lang-toggle" role="group" aria-label="Language">
            {LANGS.map((l) => (
              <button
                key={l.code}
                type="button"
                className={lang === l.code ? 'active' : ''}
                onClick={() => setLang(l.code)}
              >
                {l.label}
              </button>
            ))}
          </div>
          <span className={`pill ${isOnline ? 'pill-green' : 'pill-red'}`}>
            <span className={`live-dot ${isOnline ? 'dot-green' : 'dot-red'}`} /> {isOnline ? t.onlineNow : t.offlineNow}
          </span>
        </div>
      </div>

      {queueLen > 0 && (
        <div className="queue-note" role="status">
          {queueLen} {t.queueWaiting} - {isOnline ? 'syncing automatically...' : 'will send when the network returns.'}
        </div>
      )}

      {result ? (
        <div className={`card result-card ${result.offline ? 'result-offline' : 'result-ok'}`} role="status">
          <div className="result-icon" aria-hidden="true">
            {result.offline ? (
              <svg viewBox="0 0 24 24" width="34" height="34" fill="none" stroke="currentColor" strokeWidth="2.2">
                <path d="M5 12.5l4.5 4.5L19 7.5" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            ) : (
              <svg viewBox="0 0 24 24" width="34" height="34" fill="none" stroke="currentColor" strokeWidth="2.2">
                <path d="M5 12.5l4.5 4.5L19 7.5" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            )}
          </div>
          <h2>{result.offline ? t.savedOffline : t.successTitle}</h2>
          {!result.offline && <p>{t.successMsg}</p>}
          <div className="result-meta">
            <span className="house-id">{result.houseId}</span>
            <span className={`pill ${result.urgency === 'high' ? 'pill-red' : result.urgency === 'medium' ? 'pill-amber' : 'pill-slate'}`}>
              {priorityLabel(result.urgency)}
            </span>
          </div>
          {result.offline && (
            <p className="result-hint">
              This report is saved on your phone and will be sent automatically the moment the network comes back.
            </p>
          )}
          {result.isPotentialDuplicate && <p className="result-hint warn">{t.duplicate}</p>}
          <button
            type="button"
            className="btn btn-primary btn-lg btn-block"
            onClick={() => {
              setResult(null);
              setError('');
              if (navigator.onLine) loadNextHouseId();
            }}
          >
            {t.reportAnother}
          </button>
        </div>
      ) : (
        <form className="report-form" onSubmit={handleSubmit} noValidate>
          {/* 1. House ID */}
          <section className="card form-card">
            <div className="house-row">
              <div>
                <span className="form-label">
                  {t.houseId} <em>{EN.houseId}</em>
                </span>
                <span className="house-big">{houseId}</span>
              </div>
              <span className="pill pill-blue-soft">{t.houseIdAuto}</span>
            </div>
          </section>

          {/* 2. Who */}
          <section className="card form-card">
            <div className="grid-2">
              <label className="field">
                <span className="form-label">
                  {t.name} <em>{EN.name}</em> <b className="req">{t.required}</b>
                </span>
                <input
                  type="text"
                  value={form.name}
                  onChange={(e) => setField('name', e.target.value)}
                  placeholder={t.namePh}
                  autoComplete="name"
                />
              </label>
              <label className="field">
                <span className="form-label">Email <em>optional · for relief contact only</em></span>
                <input
                  type="email"
                  value={form.email}
                  onChange={(e) => setField('email', e.target.value)}
                  placeholder="you@example.com"
                  autoComplete="email"
                />
              </label>
              <label className="field">
                <span className="form-label">
                  {t.phone} <em>{EN.phone}</em> <b className="req">{t.required}</b>
                </span>
                <input
                  type="tel"
                  inputMode="numeric"
                  value={form.phone}
                  onChange={(e) => setField('phone', e.target.value)}
                  placeholder={t.phonePh}
                  autoComplete="tel"
                />
              </label>
            </div>

            <div className="field">
              <span className="form-label">
                {t.ward} <em>{EN.ward}</em>
              </span>
              <div className="seg-row">
                {WARDS.map((w) => (
                  <button
                    key={w}
                    type="button"
                    className={`seg-btn ${form.ward === w ? 'active' : ''}`}
                    onClick={() => setField('ward', w)}
                    aria-pressed={form.ward === w}
                  >
                    Ward {w}
                  </button>
                ))}
              </div>
            </div>

            <label className="field">
              <span className="form-label">
                {t.tole} <em>{EN.tole}</em>
              </span>
              <input
                type="text"
                list="tole-list"
                value={form.tole}
                onChange={(e) => setField('tole', e.target.value)}
                placeholder={t.tolePh}
              />
              <datalist id="tole-list">
                {TOLE_SUGGESTIONS.map((tl) => (
                  <option key={tl} value={tl} />
                ))}
              </datalist>
            </label>

            <div className="field">
              <span className="form-label">
                {t.family} <em>{EN.family}</em>
              </span>
              <div className="num-grid" role="group" aria-label="Family size">
                {FAMILY_SIZES.map((n) => (
                  <button
                    key={n}
                    type="button"
                    className={`num-btn ${form.familySize === n ? 'active' : ''}`}
                    onClick={() => setField('familySize', n)}
                    aria-pressed={form.familySize === n}
                  >
                    {n}
                  </button>
                ))}
              </div>
            </div>
          </section>

          {/* 3. Needs */}
          <section className="card form-card">
            <span className="form-label">
              {t.needsLabel} <em>{EN.needsLabel}</em> <b className="req">{t.required}</b>
            </span>
            <div className="chip-grid">
              {NEED_OPTIONS.map((type) => {
                const active = form.needType.includes(type);
                return (
                  <button
                    key={type}
                    type="button"
                    className={`chip-btn ${active ? 'active' : ''}`}
                    onClick={() => toggleNeed(type)}
                    aria-pressed={active}
                  >
                    <span className="chip-main">{t[type]}</span>
                    <span className="chip-sub">{ITEM_NAMES[type]}</span>
                  </button>
                );
              })}
            </div>
          </section>

          {/* 4. Vulnerability */}
          <section className="card form-card">
            <span className="form-label">
              {t.vulnerableLabel} <em>{EN.vulnerableLabel}</em>
            </span>
            <div className="check-grid">
              <button
                type="button"
                className={`check-btn ${form.womanHeaded ? 'active' : ''}`}
                onClick={() => setField('womanHeaded', !form.womanHeaded)}
                aria-pressed={form.womanHeaded}
              >
                <span className="check-box" aria-hidden="true" />
                <span className="check-text">
                  {t.womanHeaded}
                  <em>{EN.womanHeaded}</em>
                </span>
              </button>
              {VULN_OPTIONS.map((v) => {
                const active = form.vulnerable.includes(v);
                return (
                  <button
                    key={v}
                    type="button"
                    className={`check-btn ${active ? 'active' : ''}`}
                    onClick={() => toggleVuln(v)}
                    aria-pressed={active}
                  >
                    <span className="check-box" aria-hidden="true" />
                    <span className="check-text">
                      {t[v]}
                      <em>{EN[v]}</em>
                    </span>
                  </button>
                );
              })}
            </div>
          </section>

          {/* 5. SOS + GPS */}
          <section className={`card form-card sos-card ${form.isSOS ? 'sos-on' : ''}`}>
            <button
              type="button"
              role="switch"
              aria-checked={form.isSOS}
              className={`sos-switch ${form.isSOS ? 'on' : ''}`}
              onClick={() => setField('isSOS', !form.isSOS)}
            >
              <span className="sos-text">
                <strong>{t.sos}</strong>
                <em>{t.sosHint}</em>
              </span>
              <span className="switch-track" aria-hidden="true">
                <span className="switch-knob" />
              </span>
            </button>

            <div className="gps-row">
              <button type="button" className="btn btn-outline btn-block" onClick={getGps} disabled={gpsState === 'getting'}>
                {gpsState === 'getting' ? t.gpsGetting : t.gps}
              </button>
              {gpsState === 'done' && (
                <span className="gps-ok">
                  {t.gpsDone}: {coords.lat}, {coords.lng}
                  {gpsAccuracy !== null ? ` (±${gpsAccuracy} m)` : ''}
                </span>
              )}
              {gpsState === 'fail' && (
                <span className="gps-fail">
                  {t.gpsFail}
                  {gpsError ? ` — ${gpsError}` : ''}
                </span>
              )}
            </div>
          </section>

          {error && (
            <p className="form-err" role="alert">
              {error}
            </p>
          )}

          <button type="submit" className="btn btn-primary btn-xl btn-block" disabled={submitting}>
            {submitting ? t.submitting : t.submit}
          </button>

          <p className="report-privacy">
            Your name and phone number are visible only to the Ward 6/7 control room. The public transparency page
            shows only your house ID, ward and delivery status.
          </p>
        </form>
      )}
    </div>
  );
}
