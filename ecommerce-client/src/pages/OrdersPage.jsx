import { useMemo } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ErrorMessage, PageLoader } from '../components/Feedback';
import Pagination from '../components/Pagination';
import StatusBadge from '../components/StatusBadge';
import { useOrders } from '../hooks/queries';
import { usePageTitle } from '../hooks/usePageTitle';
import { formatDateTime, formatPrice } from '../lib/format';
import { ORDER_STATUSES, itemsSummary, orderShortId, readOrderFilters, statusInfo } from '../lib/orders';
import { toSearch, updateParams } from '../lib/productFilters';

export default function OrdersPage() {
  usePageTitle('My orders');
  const [params, setParams] = useSearchParams();
  const filters = useMemo(() => readOrderFilters(params), [params]);
  const query = useOrders(filters);
  const { data } = query;

  const hrefFor = (changes) => ({ search: toSearch(updateParams(params, changes)) });

  let body;
  if (query.isPending) {
    body = <PageLoader label="Loading your orders…" />;
  } else if (query.isError) {
    body = <ErrorMessage title="Could not load your orders" error={query.error} onRetry={() => query.refetch()} />;
  } else if (data.items.length === 0) {
    body =
      data.pagination.total > 0 ? (
        <div className="empty">
          <h2>This page does not exist</h2>
          <Link className="btn btn-primary" to={hrefFor({ page: null })}>
            Go to the first page
          </Link>
        </div>
      ) : (
        <div className="empty">
          <h2>{filters.status ? 'No orders with this status' : 'No orders yet'}</h2>
          <p className="muted">When you place an order it will show up here.</p>
          <Link className="btn btn-primary" to="/products">
            Browse products
          </Link>
        </div>
      );
  } else {
    body = (
      <>
        <ul className="order-list">
          {data.items.map((order) => (
            <li key={order.id} className="order-row card">
              <div>
                <Link to={`/orders/${order.id}`} className="order-id">
                  Order #{orderShortId(order.id)}
                </Link>
                <p className="muted small">Placed {formatDateTime(order.createdAt)}</p>
              </div>
              <p className="order-items">{itemsSummary(order)}</p>
              <p className="order-amount">{formatPrice(order.totalAmount)}</p>
              <StatusBadge status={order.status} />
            </li>
          ))}
        </ul>
        <Pagination
          page={data.pagination.page}
          totalPages={data.pagination.totalPages}
          hrefFor={(p) => hrefFor({ page: p > 1 ? p : null })}
        />
      </>
    );
  }

  return (
    <>
      <div className="results-head">
        <h1>My orders</h1>
        <div className="sort">
          <label htmlFor="status">Status</label>
          <select
            id="status"
            value={filters.status}
            onChange={(e) => setParams(updateParams(params, { status: e.target.value }))}
          >
            <option value="">All orders</option>
            {ORDER_STATUSES.map((s) => (
              <option key={s} value={s}>
                {statusInfo(s).label}
              </option>
            ))}
          </select>
        </div>
      </div>
      {body}
    </>
  );
}