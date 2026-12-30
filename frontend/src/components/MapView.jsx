import { useEffect, useMemo, useRef, useState } from 'react';
import { MapContainer, TileLayer, CircleMarker, Marker, Popup, Tooltip, useMap } from 'react-leaflet';
import { divIcon } from 'leaflet';
import { ITEM_NAMES, VULNERABLE_NAMES } from '../i18n/translations';

export const TIKAPUR_CENTER = [28.5245, 81.1012];

const STATUS_COLOR = {
  pending: '#dc2626',
  assigned: '#d97706',
  delivered: '#16a34a',
};

// Stable pseudo-offset so a report without GPS still lands inside Tikapur on the map
const fallbackCoords = (houseId = '') => {
  let h = 0;
  for (let i = 0; i < houseId.length; i++) h = (h * 31 + houseId.charCodeAt(i)) % 100000;
  const dLat = ((h % 41) - 20) / 10000; // +-0.002
  const dLng = (((Math.floor(h / 41) % 41) - 20) / 10000) * 1.6;
  return [TIKAPUR_CENTER[0] + dLat, TIKAPUR_CENTER[1] + dLng];
};

const hasCoords = (n) =>
  n &&
  typeof n.lat === 'number' &&
  typeof n.lng === 'number' &&
  Number.isFinite(n.lat) &&
  Number.isFinite(n.lng);

const coordsForNeed = (n) => (hasCoords(n) ? [n.lat, n.lng] : fallbackCoords(n.houseId));

const needKey = (n) => n._id || n.houseId;

const pinIcon = (color) =>
  divIcon({
    className: 'report-pin',
    html: `<span class="report-pin-inner" style="background:${color}"><span class="report-pin-core"></span></span>`,
    iconSize: [30, 44],
    iconAnchor: [15, 42],
    popupAnchor: [0, -38],
    tooltipAnchor: [0, -34],
  });

const NeedDetails = ({ need, showEmail = true }) => {
  const pos = coordsForNeed(need);
  const realCoords = hasCoords(need);
  const created = need.createdAt ? new Date(need.createdAt).toLocaleString() : '';
  const needs = (need.needType || []).map((t) => ITEM_NAMES[t] || t).join(', ');
  const vuln = (need.vulnerable || []).map((v) => VULNERABLE_NAMES[v] || v).join(', ');

  return (
    <div className="map-popup">
      <strong>
        {need.houseId} {need.isSOS ? '· SOS' : ''}
      </strong>
      <span className={`map-popup-badge status-${need.status}`}>
        {need.status} · {need.urgency} priority
      </span>
      <span>
        <b>Name:</b> {need.reporterName || '—'}
      </span>
      <span>
        <b>Phone:</b>{' '}
        {need.phone ? (
          <a href={`tel:${need.phone}`} onClick={(e) => e.stopPropagation()}>
            {need.phone}
          </a>
        ) : (
          '—'
        )}
      </span>
      {showEmail && (
        <span>
          <b>Email:</b>{' '}
          {need.contactEmail ? (
            <a href={`mailto:${need.contactEmail}`} onClick={(e) => e.stopPropagation()}>
              {need.contactEmail}
            </a>
          ) : (
            '—'
          )}
        </span>
      )}
      <span>
        <b>Needs:</b> {needs || '—'}
      </span>
      <span>
        <b>Family:</b> {need.familySize || '—'}
        {need.womanHeaded ? ' · Woman-headed' : ''}
      </span>
      {vuln && (
        <span>
          <b>Vulnerable:</b> {vuln}
        </span>
      )}
      <span>
        <b>Place:</b> {need.tole ? `${need.tole}, ` : ''}Ward {need.ward}
      </span>
      <span>
        <b>Location:</b>{' '}
        {realCoords
          ? `${need.lat.toFixed(5)}, ${need.lng.toFixed(5)}`
          : `No GPS · approx. ${pos[0].toFixed(4)}, ${pos[1].toFixed(4)}`}
      </span>
      {created && (
        <span>
          <b>Reported:</b> {created}
        </span>
      )}
      {realCoords && (
        <a
          className="map-popup-link"
          href={`https://www.google.com/maps/search/?api=1&query=${need.lat},${need.lng}`}
          target="_blank"
          rel="noreferrer"
          onClick={(e) => e.stopPropagation()}
        >
          Open exact location in Google Maps
        </a>
      )}
    </div>
  );
};

// Runs inside MapContainer so it can control the Leaflet map instance.
function MapEffects({ needs, focusNeed, focusTick, fitTick, markerRefs }) {
  const map = useMap();
  const lastFocusKey = useRef('');
  const lastFitTick = useRef(0);

  // Fly to the newest report (on first load and whenever a new report arrives or the button is pressed)
  useEffect(() => {
    if (!focusNeed) return undefined;
    const key = `${needKey(focusNeed)}:${focusTick}`;
    if (lastFocusKey.current === key) return undefined;
    lastFocusKey.current = key;

    const pos = coordsForNeed(focusNeed);
    map.flyTo(pos, Math.max(map.getZoom(), 16), { animate: true, duration: 1.2 });

    const timer = setTimeout(() => {
      const marker = markerRefs.current[needKey(focusNeed)];
      if (marker && typeof marker.openPopup === 'function') marker.openPopup();
    }, 1250);

    return () => clearTimeout(timer);
  }, [focusNeed, focusTick, map, markerRefs]);

  // "Fit all reports" button: zoom out just enough to show every visible report
  useEffect(() => {
    if (!fitTick || lastFitTick.current === fitTick || !needs.length) return;
    lastFitTick.current = fitTick;
    const points = needs.map(coordsForNeed);
    map.fitBounds(points, { padding: [36, 36], maxZoom: 15, animate: true, duration: 1 });
  }, [fitTick, needs, map]);

  return null;
}

export default function MapView({
  needs = [],
  shelters = [],
  height = 440,
  center = TIKAPUR_CENTER,
  zoom = 14,
  showLegend = true,
  focusNeedId = null,
  showEmail = true,
}) {
  const [focusTick, setFocusTick] = useState(0);
  const [fitTick, setFitTick] = useState(0);
  const markerRefs = useRef({});

  // Newest report by createdAt is the default target; callers can focus a specific report.
  const latestNeed = useMemo(() => {
    if (!needs.length) return null;
    return needs.reduce((latest, n) => {
      if (!latest) return n;
      const t = new Date(n.createdAt || 0).getTime();
      const lt = new Date(latest.createdAt || 0).getTime();
      return t >= lt ? n : latest;
    }, null);
  }, [needs]);

  const targetNeed = useMemo(() => {
    if (focusNeedId) {
      const picked = needs.find((n) => needKey(n) === focusNeedId);
      if (picked) return picked;
    }
    return latestNeed;
  }, [needs, focusNeedId, latestNeed]);

  const focusedKey = targetNeed ? needKey(targetNeed) : null;

  return (
    <div className="map-wrap" style={{ height }}>
      <MapContainer center={center} zoom={zoom} scrollWheelZoom style={{ height: '100%', width: '100%' }} className="map-canvas">
        <TileLayer
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
          url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
        />

        <MapEffects
          needs={needs}
          focusNeed={targetNeed}
          focusTick={focusTick}
          fitTick={fitTick}
          markerRefs={markerRefs}
        />

        {shelters.map((s) => (
          <CircleMarker
            key={`shelter-${s._id}`}
            center={[s.lat, s.lng]}
            radius={6}
            pathOptions={{ color: '#1d4ed8', fillColor: '#3b82f6', fillOpacity: 0.9, weight: 2 }}
          >
            <Tooltip direction="top" offset={[0, -6]} opacity={1} className="map-tooltip">
              <div className="map-popup">
                <strong>{s.name}</strong>
                <span>Shelter · Ward {s.ward}</span>
                <span>
                  Occupancy: {s.occupied}/{s.capacity}
                </span>
                {s.contact && (
                  <span>
                    <b>Contact:</b> {s.contact}
                  </span>
                )}
              </div>
            </Tooltip>
            <Popup>
              <div className="map-popup">
                <strong>{s.name}</strong>
                <span className="map-popup-tag tag-blue">Shelter · Ward {s.ward}</span>
                <span>
                  Occupancy: {s.occupied}/{s.capacity}
                </span>
                {s.contact && (
                  <span>
                    <b>Contact:</b> {s.contact}
                  </span>
                )}
                {(s.facilities || []).length > 0 && (
                  <span>
                    <b>Facilities:</b> {(s.facilities || []).join(', ')}
                  </span>
                )}
              </div>
            </Popup>
          </CircleMarker>
        ))}

        {needs.map((n) => {
          const color = STATUS_COLOR[n.status] || '#64748b';
          const pos = coordsForNeed(n);
          const big = n.status === 'pending' && n.urgency === 'high';
          const key = needKey(n);
          const isFocused = key === focusedKey;

          // The newest report gets a real pointer pin and its details open automatically.
          if (isFocused) {
            return (
              <Marker
                key={`focus-${key}`}
                position={pos}
                icon={pinIcon(color)}
                zIndexOffset={1000}
                ref={(marker) => {
                  if (marker) markerRefs.current[key] = marker;
                }}
              >
                <Tooltip direction="top" offset={[0, -4]} opacity={1} className="map-tooltip">
                  <NeedDetails need={n} showEmail={showEmail} />
                </Tooltip>
                <Popup autoPan>
                  <NeedDetails need={n} showEmail={showEmail} />
                </Popup>
              </Marker>
            );
          }

          return (
            <CircleMarker
              key={key}
              center={pos}
              radius={big ? 10 : 7}
              pathOptions={{
                color: '#ffffff',
                weight: 2,
                fillColor: color,
                fillOpacity: 0.85,
              }}
            >
              <Tooltip direction="top" offset={[0, -6]} opacity={1} className="map-tooltip">
                <NeedDetails need={n} showEmail={showEmail} />
              </Tooltip>
              <Popup>
                <NeedDetails need={n} showEmail={showEmail} />
              </Popup>
            </CircleMarker>
          );
        })}
      </MapContainer>

      <div className="map-actions">
        {targetNeed && (
          <button type="button" className="map-action-btn" onClick={() => setFocusTick((v) => v + 1)}>
            ⌖ {focusNeedId ? 'Focus report' : 'Latest report'}
          </button>
        )}
        {needs.length > 0 && (
          <button type="button" className="map-action-btn" onClick={() => setFitTick((v) => v + 1)}>
            ⤢ Fit all
          </button>
        )}
      </div>

      {showLegend && (
        <div className="map-legend" aria-label="Map legend">
          <span>
            <i style={{ background: STATUS_COLOR.pending }} /> Pending
          </span>
          <span>
            <i style={{ background: STATUS_COLOR.assigned }} /> Assigned
          </span>
          <span>
            <i style={{ background: STATUS_COLOR.delivered }} /> Delivered
          </span>
          <span>
            <i style={{ background: '#3b82f6' }} /> Shelter
          </span>
        </div>
      )}
    </div>
  );
}
