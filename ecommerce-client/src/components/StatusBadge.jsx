import { statusInfo } from '../lib/orders';

export default function StatusBadge({ status }) {
  const { label, tone } = statusInfo(status);
  return <span className={`badge ${tone}`}>{label}</span>;
}