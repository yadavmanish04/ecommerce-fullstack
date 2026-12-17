import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import BarChart from '../../components/admin/BarChart';
import StatCard from '../../components/admin/StatCard';
import { ErrorMessage, PageLoader } from '../../components/Feedback';
import {
  useAdminLowStock,
  useAdminOverview,
  useAdminSales,
  useAdminTopProducts,
} from '../../hooks/adminQueries';
import { usePageTitle } from '../../hooks/usePageTitle';
import { formatPeriod } from '../../lib/charts';
import {
  MAX_RANGE_DAYS,
  RANGE_PRESETS,
  daysBetween,
  formatDay,
  intervalFor,
  isRealDay,
  istToday,
  matchingPreset,
  presetRange,
  readRange,
} from '../../lib/dates';
import { formatPrice } from '../../lib/format';
import { ORDER_STATUSES, statusInfo } from '../../lib/orders';

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

function RangePicker({ range, today, onChange }) {
  const [error, setError] = useState('');
  const active = matchingPreset(range, today);

  function handlePreset(id) {
    setError('');
    onChange(presetRange(id, today));
  }

  function handleSubmit(e) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const from = String(form.get('from') ?? '');
    const to = String(form.get('to') ?? '');

    if (!isRealDay(from) || !isRealDay(to)) return setError('Choose both dates');
    if (from > to) return setError('The start date must not be after the end date');
    if (daysBetween(from, to) > MAX_RANGE_DAYS) return setError(`Choose a range of at most ${MAX_RANGE_DAYS} days`);

    setError('');
    return onChange({ from, to });
  }

  return (
    <div className="range-bar">
      <div className="seg" role="group" aria-label="Date range">
        {RANGE_PRESETS.map((p) => (
          <button
            key={p.id}
            type="button"
            className={active === p.id ? 'seg-btn active' : 'seg-btn'}
            aria-pressed={active === p.id}
            onClick={() => handlePreset(p.id)}
          >
            {p.label}
          </button>
        ))}
      </div>

      <form className="range-form" onSubmit={handleSubmit} key={`${range.from}_${range.to}`} noValidate>
        <div>
          <label htmlFor="range-from">From</label>
          <input id="range-from" type="date" name="from" defaultValue={range.from} />
        </div>
        <div>
          <label htmlFor="range-to">To</label>
          <input id="range-to" type="date" name="to" defaultValue={range.to} />
        </div>
        <button className="btn btn-secondary btn-sm">Apply</button>
      </form>

      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

function OverviewSection({ range }) {
  const query = useAdminOverview(range);

  if (query.isPending) return <PageLoader label="Loading numbers…" />;
  if (query.isError) {
    return <ErrorMessage title="Could not load the summary" error={query.error} onRetry={() => query.refetch()} />;
  }

  const { revenue: r, ordersByStatus: counts, newCustomers } = query.data;

  return (
    <div className={query.isPlaceholderData ? 'dimmed' : undefined} aria-busy={query.isPlaceholderData}>
      <dl className="stats">
        <StatCard label="Net revenue" value={formatPrice(r.net)} hint={`Gross ${formatPrice(r.gross)} before refunds`} />
        <StatCard label="Paid orders" value={r.paidOrders} />
        <StatCard label="Average order" value={formatPrice(r.averageOrderValue)} />
        <StatCard label="Units sold" value={r.unitsSold} />
        <StatCard label="Refunded" value={formatPrice(r.refunded)} hint={`${plural(r.refundedOrders, 'order')} refunded`} />
        <StatCard label="New customers" value={newCustomers} hint="Sign-ups in this period" />
      </dl>

      <section className="card" aria-labelledby="status-heading">
        <h2 id="status-heading">Orders by status</h2>
        <p className="muted small">Orders placed in this period ({counts.total} in total).</p>
        <ul className="status-list" aria-label="Orders by status">
          {ORDER_STATUSES.map((s) => {
            const n = counts[s] ?? 0;
            const pct = counts.total ? Math.round((n / counts.total) * 100) : 0;
            return (
              <li key={s}>
                <Link to={`/admin/orders?status=${s}`}>{statusInfo(s).label}</Link>
                <span className="status-bar" aria-hidden="true">
                  <span style={{ width: `${pct}%` }} />
                </span>
                <strong>{n}</strong>
              </li>
            );
          })}
        </ul>
      </section>
    </div>
  );
}

function SalesSection({ range, interval }) {
  const query = useAdminSales(range, interval);
  let body;

  if (query.isPending) {
    body = <PageLoader label="Loading sales…" />;
  } else if (query.isError) {
    body = <ErrorMessage title="Could not load sales" error={query.error} onRetry={() => query.refetch()} />;
  } else {
    const data = query.data.series.map((s) => ({
      label: formatPeriod(s.period),
      value: s.revenue,
      detail: plural(s.orders, 'order'),
    }));
    body = (
      <div className={query.isPlaceholderData ? 'dimmed' : undefined}>
        <BarChart data={data} label={interval === 'month' ? 'Revenue per month' : 'Revenue per day'} />
        <p className="muted small">
          {formatPrice(query.data.totals.revenue)} from {plural(query.data.totals.orders, 'paid order')}
        </p>
      </div>
    );
  }

  return (
    <section className="card" aria-labelledby="sales-heading">
      <h2 id="sales-heading">Sales</h2>
      {body}
    </section>
  );
}

function TopProductsSection({ range }) {
  const [by, setBy] = useState('revenue');
  const query = useAdminTopProducts(range, by);
  let body;

  if (query.isPending) {
    body = <PageLoader label="Loading products…" />;
  } else if (query.isError) {
    body = <ErrorMessage title="Could not load top products" error={query.error} onRetry={() => query.refetch()} />;
  } else if (query.data.items.length === 0) {
    body = <p className="muted">No sales in this period.</p>;
  } else {
    body = (
      <div className="table-wrap">
        <table className="table compact">
          <caption className="visually-hidden">Top products</caption>
          <thead>
            <tr>
              <th scope="col">Product</th>
              <th scope="col" className="num">Units</th>
              <th scope="col" className="num">Revenue</th>
            </tr>
          </thead>
          <tbody>
            {query.data.items.map((item) => (
              <tr key={item.productId}>
                <td>
                  {item.slug ? <Link to={`/admin/products/${item.productId}`}>{item.name}</Link> : item.name}
                  {item.slug && !item.isActive && <span className="badge danger"> Hidden</span>}
                </td>
                <td className="num">{item.unitsSold}</td>
                <td className="num">{formatPrice(item.revenue)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }

  return (
    <section className="card" aria-labelledby="top-heading">
      <div className="section-head">
        <h2 id="top-heading">Top products</h2>
        <div className="seg" role="group" aria-label="Rank by">
          {[
            ['revenue', 'By revenue'],
            ['units', 'By units'],
          ].map(([value, label]) => (
            <button
              key={value}
              type="button"
              className={by === value ? 'seg-btn active' : 'seg-btn'}
              aria-pressed={by === value}
              onClick={() => setBy(value)}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      {body}
    </section>
  );
}

function LowStockSection() {
  const [threshold, setThreshold] = useState(5);
  const query = useAdminLowStock(threshold);
  let body;

  if (query.isPending) {
    body = <PageLoader label="Loading stock…" />;
  } else if (query.isError) {
    body = <ErrorMessage title="Could not load stock" error={query.error} onRetry={() => query.refetch()} />;
  } else if (query.data.items.length === 0) {
    body = <p className="muted">Nothing is running low.</p>;
  } else {
    const { items, total, outOfStock } = query.data;
    body = (
      <>
        <p className="muted small">
          {total} {total === 1 ? 'product' : 'products'} at or below {threshold}. {outOfStock} out of stock overall.
        </p>
        <div className="table-wrap">
          <table className="table compact">
            <caption className="visually-hidden">Low stock</caption>
            <thead>
              <tr>
                <th scope="col">Product</th>
                <th scope="col">Category</th>
                <th scope="col" className="num">Stock</th>
              </tr>
            </thead>
            <tbody>
              {items.map((p) => (
                <tr key={p.id}>
                  <td>
                    <Link to={`/admin/products/${p.id}`}>{p.name}</Link>
                  </td>
                  <td>{p.category?.name ?? '—'}</td>
                  <td className="num">
                    {p.stock === 0 ? <span className="badge danger">Out of stock</span> : <span className="warn-text">{p.stock}</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {total > items.length && (
          <p className="small">
            Showing {items.length} of {total}. <Link to="/admin/products?sort=stock_asc">See all by lowest stock</Link>
          </p>
        )}
      </>
    );
  }

  return (
    <section className="card" aria-labelledby="low-heading">
      <div className="section-head">
        <h2 id="low-heading">Low stock</h2>
        <div>
          <label htmlFor="threshold">Show products with stock</label>
          <select id="threshold" value={threshold} onChange={(e) => setThreshold(Number(e.target.value))}>
            {[0, 5, 10, 20].map((n) => (
              <option key={n} value={n}>
                {n === 0 ? 'Out of stock only' : `${n} or fewer`}
              </option>
            ))}
          </select>
        </div>
      </div>
      {body}
    </section>
  );
}

export default function AdminDashboardPage() {
  usePageTitle('Dashboard · Admin');
  const [params, setParams] = useSearchParams();
  const today = istToday();
  const range = useMemo(() => readRange(params, today), [params, today]);
  const interval = intervalFor(range);

  function changeRange(next) {
    const fallback = presetRange('30d', today);
    // Default range par URL saaf rakhte hain
    setParams(next.from === fallback.from && next.to === fallback.to ? new URLSearchParams() : new URLSearchParams(next));
  }

  return (
    <>
      <div>
        <h1>Dashboard</h1>
        <p className="muted">
          {formatDay(range.from)} to {formatDay(range.to)} ({plural(daysBetween(range.from, range.to), 'day')})
        </p>
      </div>

      <RangePicker range={range} today={today} onChange={changeRange} />
      <OverviewSection range={range} />
      <SalesSection range={range} interval={interval} />

      <div className="admin-two-col">
        <TopProductsSection range={range} />
        <LowStockSection />
      </div>

      <p className="muted small">
        Revenue is counted on the day the payment was received (India time). Cancelled and refunded orders are not part of net
        revenue; refunds are shown separately.
      </p>
    </>
  );
}