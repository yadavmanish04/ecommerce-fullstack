import { formatCompactPrice, niceScale } from '../../lib/charts';
import { formatPrice } from '../../lib/format';

const W = 720;
const H = 280;
const M = { top: 12, right: 8, bottom: 36, left: 56 };

// data: [{ label: '5 Dec', value: 20000 (paise), detail: '1 order' }]
export default function BarChart({ data, label }) {
  const max = Math.max(0, ...data.map((d) => d.value));
  if (data.length === 0 || max === 0) {
    return <p className="muted chart-empty">No sales in this period.</p>;
  }

  const { top, ticks } = niceScale(max);
  const innerW = W - M.left - M.right;
  const innerH = H - M.top - M.bottom;
  const slot = innerW / data.length;
  const barW = Math.max(1, slot * 0.7);
  const every = Math.ceil(data.length / 8); // lagbhag 8 label se zyada nahi, warna ek-doosre par chadh jayenge
  const y = (v) => M.top + innerH - (v / top) * innerH;

  return (
    <figure className="chart">
      <svg viewBox={`0 0 ${W} ${H}`} className="chart-svg" role="presentation" aria-hidden="true">
        {ticks.map((t) => (
          <g key={t}>
            <line x1={M.left} x2={W - M.right} y1={y(t)} y2={y(t)} className="grid-line" />
            <text x={M.left - 8} y={y(t)} className="y-label" textAnchor="end" dominantBaseline="middle">
              {formatCompactPrice(t)}
            </text>
          </g>
        ))}

        {data.map((d, i) => {
          const x = M.left + i * slot + (slot - barW) / 2;
          return (
            <g key={`${d.label}-${i}`}>
              {d.value > 0 && (
                <rect className="bar" x={x} y={y(d.value)} width={barW} height={(d.value / top) * innerH} rx="2">
                  <title>{`${d.label}: ${formatPrice(d.value)}${d.detail ? `, ${d.detail}` : ''}`}</title>
                </rect>
              )}
              {i % every === 0 && (
                <text className="x-label" x={x + barW / 2} y={H - M.bottom + 18} textAnchor="middle">
                  {d.label}
                </text>
              )}
            </g>
          );
        })}
      </svg>

      <table className="visually-hidden">
        <caption>{label}</caption>
        <thead>
          <tr>
            <th scope="col">Period</th>
            <th scope="col">Revenue</th>
            <th scope="col">Orders</th>
          </tr>
        </thead>
        <tbody>
          {data.map((d, i) => (
            <tr key={`${d.label}-${i}`}>
              <th scope="row">{d.label}</th>
              <td>{formatPrice(d.value)}</td>
              <td>{d.detail}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  );
}