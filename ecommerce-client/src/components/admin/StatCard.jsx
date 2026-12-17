export default function StatCard({ label, value, hint }) {
  return (
    <div className="stat">
      <dt className="stat-label">{label}</dt>
      <dd className="stat-value">{value}</dd>
      {hint && <dd className="muted small">{hint}</dd>}
    </div>
  );
}