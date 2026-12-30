import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import api from '../services/api';
import socket from '../services/socket';

const fmtTime = (iso) => {
  if (!iso) return '';
  try {
    return new Date(iso).toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
};

export default function HomePage() {
  const [transparency, setTransparency] = useState(null);
  const [alerts, setAlerts] = useState([]);
  const [shelters, setShelters] = useState([]);
  const [down, setDown] = useState(false);

  useEffect(() => {
    let alive = true;
    const load = async () => {
      try {
        const [t, a, s] = await Promise.all([
          api.get('/public/transparency'),
          api.get('/public/alerts'),
          api.get('/shelters'),
        ]);
        if (!alive) return;
        setTransparency(t.data);
        setAlerts(a.data || []);
        setShelters(s.data || []);
        setDown(false);
      } catch {
        if (alive) setDown(true);
      }
    };
    load();
    const id = setInterval(load, 15000);
    const onUpdate = () => {
      if (alive) load();
    };
    socket.on('need-updated', onUpdate);
    socket.on('new-need', onUpdate);
    socket.on('stock-updated', onUpdate);
    socket.on('emergency-cleared', onUpdate);
    return () => {
      alive = false;
      clearInterval(id);
      socket.off('need-updated', onUpdate);
      socket.off('new-need', onUpdate);
      socket.off('stock-updated', onUpdate);
      socket.off('emergency-cleared', onUpdate);
    };
  }, []);

  const alert = alerts[0];
  const totals = transparency?.totals || { total: 0, delivered: 0, pending: 0, assigned: 0, servedPercent: 0 };
  const wards = transparency?.wards || [];
  const bedsTotal = shelters.reduce((sum, s) => sum + s.capacity, 0);
  const bedsFree = shelters.reduce((sum, s) => sum + Math.max(0, s.capacity - s.occupied), 0);

  return (
    <div className="home">
      {alert && (
        <div className={`alert-banner alert-${alert.level}`} role="alert">
          <span className="alert-pulse" aria-hidden="true" />
          <div className="alert-body">
            <div className="alert-top">
              <strong>{alert.title}</strong>
              <span className="alert-level">{String(alert.level).toUpperCase()} ALERT</span>
            </div>
            <p>{alert.message}</p>
            <span className="alert-src">
              Source: {alert.source} · {alert.river} River · {fmtTime(alert.time)}
            </span>
          </div>
        </div>
      )}

      <section className="hero">
        <div className="hero-copy">
          <span className="eyebrow">CD-04 · Disaster Response &amp; Relief Coordination · Tikapur, Kailali</span>
          <h1>
            RahatSetu Tikapur
            <span className="hero-devanagari">राहत सेतु</span>
          </h1>
          <p className="hero-tagline">No Duplication. No One Left.</p>
          <p className="hero-sub">
            When the Mohana rises, every ward in Tikapur reports needs on one shared map. Vulnerable households are
            triaged automatically, Red Cross volunteers are dispatched with an OTP, and every delivery is published
            for the whole town to verify.
          </p>
          <div className="hero-cta">
            <Link to="/report" className="btn btn-primary btn-lg">
              Report Need
            </Link>
            <Link to="/transparency" className="btn btn-outline btn-lg">
              View Transparency
            </Link>
            <Link to="/login" className="btn btn-ghost btn-lg">
              Ward Login
            </Link>
          </div>
          {down && (
            <p className="hero-warn">
              Live stats unavailable right now - start the backend (port 5001) and this page fills itself.
            </p>
          )}
        </div>

        <aside className="hero-panel card">
          <div className="panel-head">
            <span className="live-dot" /> Live situation - Tikapur
          </div>
          <div className="served-big">
            <span className="served-number">
              {totals.delivered}
              <small>/{totals.total}</small>
            </span>
            <span className="served-label">households served</span>
          </div>
          <div className="bar">
            <div className="bar-fill bar-green" style={{ width: `${totals.servedPercent}%` }} />
          </div>
          <div className="served-meta">
            <span>{totals.servedPercent}% complete</span>
            <span>{totals.pending + totals.assigned} still open</span>
          </div>

          <div className="ward-mini">
            {wards.map((w) => (
              <div key={w.ward} className="ward-mini-row">
                <span>Ward {w.ward}</span>
                <div className="bar bar-slim">
                  <div className="bar-fill bar-blue" style={{ width: `${w.servedPercent}%` }} />
                </div>
                <span className="ward-mini-num">
                  {w.delivered}/{w.total}
                </span>
              </div>
            ))}
          </div>

          <div className="panel-foot">
            <Link to="/transparency">Open public ledger &rarr;</Link>
            {' · '}
            <Link to="/archive">Past deliveries archive &rarr;</Link>
          </div>
        </aside>
      </section>

      <section className="stat-row" aria-label="Live statistics">
        <div className="stat-card">
          <span className="stat-num">
            {totals.delivered}/{totals.total}
          </span>
          <span className="stat-label">Households served</span>
        </div>
        <div className="stat-card stat-red">
          <span className="stat-num">{totals.pending}</span>
          <span className="stat-label">Pending reports</span>
        </div>
        <div className="stat-card stat-amber">
          <span className="stat-num">{totals.assigned}</span>
          <span className="stat-label">Volunteers on the way</span>
        </div>
        <div className="stat-card stat-blue">
          <span className="stat-num">
            {bedsFree}
            <small>/{bedsTotal}</small>
          </span>
          <span className="stat-label">Shelter beds free</span>
        </div>
      </section>

      <section className="section">
        <div className="section-head">
          <h2>How RahatSetu works</h2>
          <p>Four steps from a flooded home to verified relief - designed for patchy 3G and power cuts.</p>
        </div>
        <div className="steps">
          <div className="step-card">
            <span className="step-num">01</span>
            <h3>Report in your language</h3>
            <p>
              A household files a request in Nepali, Tharu or Doteli. No app install, no login. Works offline - the
              report waits in the phone and sends itself when the network returns.
            </p>
          </div>
          <div className="step-card">
            <span className="step-num">02</span>
            <h3>Automatic triage</h3>
            <p>
              SOS, woman-headed households, elderly, pregnant, disabled and chronically ill families are flagged HIGH
              priority instantly - no clerk decides who is urgent.
            </p>
          </div>
          <div className="step-card">
            <span className="step-num">03</span>
            <h3>One map, one dispatch</h3>
            <p>
              The ward control room sees every open case on a live map. Duplicate reports from the same house are
              flagged, and each need is assigned to one volunteer with an item and quantity.
            </p>
          </div>
          <div className="step-card">
            <span className="step-num">04</span>
            <h3>OTP-verified, publicly audited</h3>
            <p>
              The volunteer closes the task only with the household's OTP. Stock decrements automatically and the
              public ledger updates - names and phone numbers never leave the system.
            </p>
          </div>
        </div>
      </section>

      <section className="section">
        <div className="section-head">
          <h2>Shelters open in Tikapur</h2>
          <p>Occupancy updates as the control room records arrivals.</p>
        </div>
        <div className="shelter-grid">
          {shelters.map((s) => {
            const pct = s.capacity ? Math.min(100, Math.round((s.occupied / s.capacity) * 100)) : 0;
            const full = pct >= 90;
            return (
              <div key={s._id} className="shelter-card card">
                <div className="shelter-top">
                  <h3>{s.name}</h3>
                  <span className={`pill ${full ? 'pill-red' : 'pill-green'}`}>{full ? 'Nearly full' : 'Space available'}</span>
                </div>
                <p className="shelter-meta">
                  Ward {s.ward} · {s.contact}
                </p>
                <div className="bar">
                  <div className={`bar-fill ${full ? 'bar-red' : 'bar-green'}`} style={{ width: `${pct}%` }} />
                </div>
                <div className="shelter-meta">
                  <span>
                    {s.occupied}/{s.capacity} beds used
                  </span>
                  <strong>{Math.max(0, s.capacity - s.occupied)} free</strong>
                </div>
                <div className="shelter-fac">
                  {(s.facilities || []).map((f) => (
                    <span key={f} className="chip chip-static">
                      {f}
                    </span>
                  ))}
                </div>
              </div>
            );
          })}
          {shelters.length === 0 && !down && <p className="muted">No shelters registered yet.</p>}
        </div>
      </section>

      <footer className="footer">
        <div>
          <strong>RahatSetu - राहत सेतु</strong>
          <span>Tikapur, Kailali · CD-04 Disaster Response &amp; Relief Coordination</span>
        </div>
        <span>Built for the households of Ward 6 &amp; 7.</span>
      </footer>
    </div>
  );
}
