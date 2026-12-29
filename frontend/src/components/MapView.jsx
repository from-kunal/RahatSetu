import { MapContainer, TileLayer, CircleMarker, Popup } from 'react-leaflet';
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

const hasCoords = (n) => typeof n.lat === 'number' && typeof n.lng === 'number' && !Number.isNaN(n.lat);

export default function MapView({
  needs = [],
  shelters = [],
  height = 440,
  center = TIKAPUR_CENTER,
  zoom = 14,
  showLegend = true,
}) {
  return (
    <div className="map-wrap" style={{ height }}>
      <MapContainer center={center} zoom={zoom} scrollWheelZoom style={{ height: '100%', width: '100%' }} className="map-canvas">
        <TileLayer
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
          url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
        />

        {shelters.map((s) => (
          <CircleMarker
            key={`shelter-${s._id}`}
            center={[s.lat, s.lng]}
            radius={6}
            pathOptions={{ color: '#1d4ed8', fillColor: '#3b82f6', fillOpacity: 0.9, weight: 2 }}
          >
            <Popup>
              <div className="map-popup">
                <strong>{s.name}</strong>
                <span className="map-popup-tag tag-blue">Shelter · Ward {s.ward}</span>
                <span>
                  Occupancy: {s.occupied}/{s.capacity}
                </span>
              </div>
            </Popup>
          </CircleMarker>
        ))}

        {needs.map((n) => {
          const color = STATUS_COLOR[n.status] || '#64748b';
          const pos = hasCoords(n) ? [n.lat, n.lng] : fallbackCoords(n.houseId);
          const big = n.status === 'pending' && n.urgency === 'high';
          return (
            <CircleMarker
              key={n._id || n.houseId}
              center={pos}
              radius={big ? 10 : 7}
              pathOptions={{
                color: '#ffffff',
                weight: 2,
                fillColor: color,
                fillOpacity: 0.85,
              }}
            >
              <Popup>
                <div className="map-popup">
                  <strong>
                    {n.houseId} {n.isSOS ? '· SOS' : ''}
                  </strong>
                  <span>{(n.needType || []).map((t) => ITEM_NAMES[t] || t).join(', ')}</span>
                  <span>
                    {n.status} · {n.urgency} priority
                  </span>
                  <span>
                    {n.tole ? `${n.tole}, ` : ''}Ward {n.ward} · Family of {n.familySize}
                  </span>
                  {(n.vulnerable || []).length > 0 && (
                    <span>Vulnerable: {n.vulnerable.map((v) => VULNERABLE_NAMES[v] || v).join(', ')}</span>
                  )}
                </div>
              </Popup>
            </CircleMarker>
          );
        })}
      </MapContainer>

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
