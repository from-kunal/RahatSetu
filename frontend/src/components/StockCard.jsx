import { displayItemName } from '../i18n/translations';

// Visual reference levels so a bar has meaning ("800kg rice" looks healthy, "40kg" looks low)
const REFERENCE = {
  rice: 1200,
  dal: 300,
  oil: 150,
  salt: 150,
  water_jar: 400,
  tarpaulin: 200,
  medicine_kit: 100,
};

export default function StockCard({ item, qty, unit }) {
  const max = REFERENCE[item] || 100;
  const pct = Math.max(2, Math.min(100, Math.round((qty / max) * 100)));
  const low = pct < 20;
  const label = displayItemName(item);

  return (
    <div className={`stock-card ${low ? 'stock-low' : ''}`}>
      <div className="stock-top">
        <span className="stock-name">{label}</span>
        <span className="stock-qty">
          {qty} <small>{unit}</small>
        </span>
      </div>
      <div className="bar bar-slim">
        <div className={`bar-fill ${low ? 'bar-red' : 'bar-green'}`} style={{ width: `${pct}%` }} />
      </div>
      {low && <span className="stock-warn">Low stock</span>}
    </div>
  );
}
