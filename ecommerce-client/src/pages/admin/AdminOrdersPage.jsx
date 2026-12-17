import { useMemo } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ErrorMessage, PageLoader } from '../../components/Feedback';
import Pagination from '../../components/Pagination';
import StatusBadge from '../../components/StatusBadge';
import { useAdminOrders } from '../../hooks/adminQueries';
import { usePageTitle } from '../../hooks/usePageTitle';
import { customerOf } from '../../lib/admin';
import { formatDateTime, formatPrice } from '../../lib/format';
import { ORDER_STATUSES, itemsSummary, orderShortId, paymentInfo, readOrderFilters, statusInfo } from '../../lib/orders';
import { toSearch, updateParams } from '../../lib/productFilters';

export default function AdminOrdersPage() {
  usePageTitle('Orders · Admin');
  const [params, setParams] = useSearchParams();
  const filters = useMemo(() => readOrderFilters(params), [params]);
  const query = useAdminOrders(filters);
  const { data } = query;

  const hrefFor = (changes) => ({ search: toSearch(updateParams(params, changes)) });

  let body;
  if (query.isPending) {
    body = <PageLoader label="Loading orders…" />;
  } else if (query.isError) {
    body = <ErrorMessage title="Could not load orders" error={query.error} onRetry={() => query.refetch()} />;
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
        </div>
      );
  } else {
    body = (
      <>
        <div className={query.isPlaceholderData ? 'table-wrap dimmed' : 'table-wrap'}>
          <table className="table">
            <caption className="visually-hidden">Orders</caption>
            <thead>
              <tr>
                <th scope="col">Order</th>
                <th scope="col">Customer</th>
                <th scope="col">Placed</th>
                <th scope="col">Items</th>
                <th scope="col" className="num">Total</th>
                <th scope="col">Status</th>
                <th scope="col">Payment</th>
              </tr>
            </thead>
            <tbody>
              {data.items.map((order) => {
                const customer = customerOf(order);
                return (
                  <tr key={order.id}>
                    <td>
                      <Link to={`/admin/orders/${order.id}`}>Order #{orderShortId(order.id)}</Link>
                    </td>
                    <td>
                      {customer ? (
                        <>
                          {customer.name}
                          <br />
                          <span className="muted small">{customer.email}</span>
                        </>
                      ) : (
                        <span className="muted">Deleted account</span>
                      )}
                    </td>
                    <td>{formatDateTime(order.createdAt)}</td>
                    <td>{itemsSummary(order)}</td>
                    <td className="num">{formatPrice(order.totalAmount)}</td>
                    <td>
                      <StatusBadge status={order.status} />
                    </td>
                    <td>
                      {paymentInfo(order.payment?.status).label}
                      {order.payment?.status === 'refund_failed' && <span className="badge warn"> Needs attention</span>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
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
        <h1>Orders</h1>
        <div className="sort">
          <label htmlFor="status">Status</label>
          <select id="status" value={filters.status} onChange={(e) => setParams(updateParams(params, { status: e.target.value }))}>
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