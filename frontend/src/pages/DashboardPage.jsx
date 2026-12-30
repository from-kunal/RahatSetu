import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useDispatch, useSelector } from 'react-redux';
import api from '../services/api';
import socket from '../services/socket';
import MapView from '../components/MapView';
import NeedCard from '../components/NeedCard';
import StockManager from '../components/StockManager';
import UserRoleManager from '../components/UserRoleManager';
import ClearDashboardPanel from '../components/ClearDashboardPanel';
import { fetchNeeds, prependNeed, applyNeedUpdated, clearNeeds } from '../store/slices/needsSlice';
import { fetchStocks, applyStockUpdated } from '../store/slices/stockSlice';
import { fetchShelters } from '../store/slices/shelterSlice';
import { assignNeed } from '../store/slices/distributionSlice';

// Two-tone chime for an incoming SOS (Web Audio, no asset needed)
const playBeep = () => {
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    [0, 0.2].forEach((offset, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = i === 0 ? 880 : 1174.66;
      gain.gain.setValueAtTime(0.0001, ctx.currentTime + offset);
      gain.gain.exponentialRampToValueAtTime(0.3, ctx.currentTime + offset + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + offset + 0.18);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(ctx.currentTime + offset);
      osc.stop(ctx.currentTime + offset + 0.2);
    });
    setTimeout(() => ctx.close().catch(() => {}), 900);
  } catch {
    // audio blocked by browser policy - the visual toast still appears
  }
};

export default function DashboardPage() {
  const dispatch = useDispatch();
  const needs = useSelector((s) => s.needs.list);
  const needsLoading = useSelector((s) => s.needs.loading);
  const stocks = useSelector((s) => s.stock.list);
  const stocksLoaded = useSelector((s) => s.stock.loaded);
  const shelters = useSelector((s) => s.shelter.list);

  const [summary, setSummary] = useState(null);
  const [volunteers, setVolunteers] = useState([]);
  const [filters, setFilters] = useState({ ward: '', status: '' });
  const [toast, setToast] = useState(null); // { text, kind }
  const [assigningId, setAssigningId] = useState(null);
  const [live, setLive] = useState(socket.connected);

  const fetchSummary = useCallback(async () => {
    try {
      const { data } = await api.get('/dashboard/summary');
      setSummary(data);
    } catch {
      // keep the last good summary; cards fall back to computed counts
    }
  }, []);

  const fetchVolunteers = useCallback(async () => {
    try {
      const { data } = await api.get('/auth/volunteers');
      setVolunteers(data || []);
    } catch {
      // keep the last good volunteer list for the assign dropdown
    }
  }, []);

  // Initial loads
  useEffect(() => {
    dispatch(fetchStocks());
    dispatch(fetchShelters());
    fetchSummary();
    fetchVolunteers();
  }, [dispatch, fetchSummary, fetchVolunteers]);

  // Reload the list whenever filters change
  useEffect(() => {
    const params = {};
    if (filters.ward) params.ward = filters.ward;
    if (filters.status) params.status = filters.status;
    dispatch(fetchNeeds(params));
  }, [dispatch, filters]);

  // Realtime: new-need (sound + prepend), need-updated, stock-updated
  useEffect(() => {
    const onConnect = () => setLive(true);
    const onDisconnect = () => setLive(false);

    const onNewNeed = (need) => {
      playBeep();
      dispatch(prependNeed(need));
      setToast({
        kind: need.isSOS ? 'sos' : 'info',
        text: `New ${need.isSOS ? 'SOS' : 'need'} · ${need.houseId} · ${need.tole || `Ward ${need.ward}`} · ${need.urgency} priority`,
      });
      fetchSummary();
    };
    const onNeedUpdated = (need) => {
      dispatch(applyNeedUpdated(need));
      fetchSummary();
    };
    const onStockUpdated = (stock) => {
      dispatch(applyStockUpdated(stock));
      fetchSummary();
    };
    const onEmergencyCleared = () => {
      dispatch(clearNeeds());
      dispatch(fetchNeeds());
      dispatch(fetchStocks());
      fetchSummary();
    };

    socket.on('connect', onConnect);
    socket.on('disconnect', onDisconnect);
    socket.on('new-need', onNewNeed);
    socket.on('need-updated', onNeedUpdated);
    socket.on('stock-updated', onStockUpdated);
    socket.on('emergency-cleared', onEmergencyCleared);
    setLive(socket.connected);

    return () => {
      socket.off('connect', onConnect);
      socket.off('disconnect', onDisconnect);
      socket.off('new-need', onNewNeed);
      socket.off('need-updated', onNeedUpdated);
      socket.off('stock-updated', onStockUpdated);
      socket.off('emergency-cleared', onEmergencyCleared);
    };
  }, [dispatch, fetchSummary]);

  // Toast auto-dismiss
  useEffect(() => {
    if (!toast) return undefined;
    const id = setTimeout(() => setToast(null), 6000);
    return () => clearTimeout(id);
  }, [toast]);

  // Client-side filter guard (a socket-prepended need may not match the active filter)
  const visibleNeeds = useMemo(
    () =>
      needs.filter(
        (n) => (!filters.ward || n.ward === Number(filters.ward)) && (!filters.status || n.status === filters.status)
      ),
    [needs, filters]
  );

  const handleAssign = async (payload) => {
    setAssigningId(payload.needId);
    try {
      const res = await dispatch(assignNeed(payload)).unwrap();
      const vName = (res.volunteerId && res.volunteerId.name) || 'Volunteer';
      const hId = (res.needId && res.needId.houseId) || '';
      setToast({ kind: 'ok', text: `Assigned ${hId} to ${vName} - ${res.qty} ${res.item}` });
      fetchSummary();
      return true;
    } catch (err) {
      setToast({ kind: 'error', text: `Assign failed: ${typeof err === 'string' ? err : 'try again'}` });
      return false;
    } finally {
      setAssigningId(null);
    }
  };

  const s = summary || {
    total: needs.length,
    pending: needs.filter((n) => n.status === 'pending').length,
    assigned: needs.filter((n) => n.status === 'assigned').length,
    delivered: needs.filter((n) => n.status === 'delivered').length,
    priorityCount: needs.filter((n) => n.urgency === 'high' && n.status !== 'delivered').length,
    servedPercent: needs.length ? Math.round((needs.filter((n) => n.status === 'delivered').length / needs.length) * 100) : 0,
    shelters,
  };

  const resetDashboardView = () => {
    dispatch(clearNeeds());
    dispatch(fetchNeeds());
    dispatch(fetchStocks());
    fetchSummary();
  };

  return (
    <div className="dash-page">
      <div className="page-head">
        <div>
          <span className="eyebrow">Ward 6 &amp; 7 control room · Live</span>
          <h1>Tikapur relief dashboard</h1>
          <p className="page-sub">
            Set the godown stock, add incoming government supplies, assign volunteers and let the OTP close the loop.
            Clearing the dashboard archives the old emergency without deleting it.
          </p>
        </div>
        <div className="dash-head-actions">
          <span className={`pill ${live ? 'pill-green' : 'pill-amber'}`}>
            <span className={`live-dot ${live ? 'dot-green' : 'dot-amber'}`} /> {live ? 'Live socket connected' : 'Reconnecting...'}
          </span>
          <Link to="/archive" className="btn btn-outline btn-sm">
            Past deliveries
          </Link>
          <ClearDashboardPanel
            summary={s}
            onCleared={(data) => {
              resetDashboardView();
              setToast({
                kind: 'ok',
                text: `Dashboard cleared · ${data.archived.needs} request${data.archived.needs === 1 ? '' : 's'} archived in Past Deliveries`,
              });
            }}
          />
        </div>
      </div>

      {toast && (
        <div className={`toast toast-${toast.kind}`} role="status">
          {toast.text}
        </div>
      )}

      <section className="summary-grid" aria-label="Summary">
        <div className="sum-card sum-red">
          <span className="sum-label">Pending</span>
          <span className="sum-num">{s.pending}</span>
          <span className="sum-foot">waiting for assignment</span>
        </div>
        <div className="sum-card sum-crimson">
          <span className="sum-label">High priority</span>
          <span className="sum-num">{s.priorityCount}</span>
          <span className="sum-foot">SOS / vulnerable, not delivered</span>
        </div>
        <div className="sum-card sum-amber">
          <span className="sum-label">Assigned</span>
          <span className="sum-num">{s.assigned}</span>
          <span className="sum-foot">volunteer on the way</span>
        </div>
        <div className="sum-card sum-green">
          <span className="sum-label">Delivered</span>
          <span className="sum-num">
            {s.delivered}
            <small>/{s.total}</small>
          </span>
          <span className="sum-foot">{s.servedPercent}% of households served</span>
        </div>
      </section>

      <div className="bar bar-progress">
        <div className="bar-fill bar-green" style={{ width: `${s.servedPercent}%` }} />
      </div>

      <section className="section-block">
        <div className="block-head">
          <h2>Godown stock · Tikapur Godam</h2>
          <span className="muted">Initial quantities are set by admin · updates automatically when a delivery is confirmed</span>
        </div>
        <StockManager stocks={stocks} loaded={stocksLoaded} onToast={setToast} />
      </section>

      <section className="section-block">
        <div className="block-head">
          <h2>Users &amp; volunteers</h2>
          <span className="muted">Make any registered, email-verified user a volunteer · takes effect immediately</span>
        </div>
        <UserRoleManager onToast={setToast} onChanged={fetchVolunteers} />
      </section>

      <div className="dash-grid">
        <section className="dash-map-col">
          <div className="card map-card">
            <MapView needs={visibleNeeds} shelters={shelters} height={520} />
          </div>

          <div className="card shelter-panel">
            <div className="block-head">
              <h3>Shelter occupancy</h3>
              <span className="muted">{shelters.length} open</span>
            </div>
            {shelters.map((sh) => {
              const pct = sh.capacity ? Math.min(100, Math.round((sh.occupied / sh.capacity) * 100)) : 0;
              const full = pct >= 90;
              return (
                <div key={sh._id} className="shelter-row">
                  <div className="shelter-row-top">
                    <span>
                      {sh.name} <em>Ward {sh.ward}</em>
                    </span>
                    <strong className={full ? 'txt-red' : ''}>
                      {sh.occupied}/{sh.capacity}
                    </strong>
                  </div>
                  <div className="bar bar-slim">
                    <div className={`bar-fill ${full ? 'bar-red' : 'bar-green'}`} style={{ width: `${pct}%` }} />
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        <section className="dash-list-col">
          <div className="list-head">
            <h2>Household requests</h2>
            <div className="list-filters">
              <select value={filters.ward} onChange={(e) => setFilters((f) => ({ ...f, ward: e.target.value }))}>
                <option value="">All wards</option>
                <option value="6">Ward 6</option>
                <option value="7">Ward 7</option>
              </select>
              <select value={filters.status} onChange={(e) => setFilters((f) => ({ ...f, status: e.target.value }))}>
                <option value="">All status</option>
                <option value="pending">Pending</option>
                <option value="assigned">Assigned</option>
                <option value="delivered">Delivered</option>
              </select>
            </div>
          </div>
          <p className="list-count">
            {visibleNeeds.length} request{visibleNeeds.length === 1 ? '' : 's'} · sorted by urgency
          </p>

          {needsLoading && visibleNeeds.length === 0 && <p className="muted">Loading requests...</p>}
          {!needsLoading && visibleNeeds.length === 0 && (
            <div className="empty-state card">
              <strong>No requests match this filter.</strong>
              <span>New reports appear here instantly with a sound alert.</span>
            </div>
          )}

          <div className="need-list">
            {visibleNeeds.map((need) => (
              <NeedCard
                key={need._id}
                need={need}
                volunteers={volunteers}
                stocks={stocks}
                onAssign={handleAssign}
                busy={assigningId === need._id}
              />
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
