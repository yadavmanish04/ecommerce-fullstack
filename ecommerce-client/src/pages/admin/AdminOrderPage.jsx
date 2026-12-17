import { Link, useParams } from 'react-router-dom';
import ConfirmButton from '../../components/ConfirmButton';
import { ErrorMessage, PageLoader } from '../../components/Feedback';
import ProductImage from '../../components/ProductImage';
import StatusBadge from '../../components/StatusBadge';
import { useOrderAdminActions } from '../../hooks/adminMutations';
import { useAdminOrder } from '../../hooks/adminQueries';
import { usePageTitle } from '../../hooks/usePageTitle';
import { actorLabel, adminActions, canRetryRefund, customerOf, refundNote } from '../../lib/admin';
import { formatDateTime, formatPrice } from '../../lib/format';
import { orderShortId, paymentInfo, statusInfo } from '../../lib/orders';
import NotFoundPage from '../NotFoundPage';

export default function AdminOrderPage() {
  const { id } = useParams();
  const query = useAdminOrder(id);
  const { setStatus, retryRefund } = useOrderAdminActions(id);
  const order = query.data;

  usePageTitle(order ? `Order #${orderShortId(order.id)} · Admin` : 'Order · Admin');

  if (query.isPending) return <PageLoader label="Loading order…" />;
  if (query.isError && !order) {
    return query.error.status === 404 ? (
      <NotFoundPage title="Order not found" message="This order does not exist." />
    ) : (
      <ErrorMessage title="Could not load this order" error={query.error} onRetry={() => query.refetch()} />
    );
  }

  const customer = customerOf(order);
  const customerId = customer?.id ?? (typeof order.user === 'string' ? order.user : null);
  const actions = adminActions(order);
  const note = refundNote(order);
  const busy = setStatus.isPending || retryRefund.isPending;
  const error = setStatus.error ?? retryRefund.error;

  // Naya action: dono mutations ki purani error saaf
  function run(fn) {
    setStatus.reset();
    retryRefund.reset();
    fn();
  }

  return (
    <>
      <nav className="breadcrumbs" aria-label="Breadcrumb">
        <Link to="/admin/orders">Orders</Link>
        <span aria-hidden="true"> / </span>
        <span>Order #{orderShortId(order.id)}</span>
      </nav>

      <div className="order-head">
        <h1>Order #{orderShortId(order.id)}</h1>
        <StatusBadge status={order.status} />
        <button type="button" className="link-btn" onClick={() => query.refetch()} disabled={query.isFetching}>
          {query.isFetching ? 'Refreshing…' : 'Refresh'}
        </button>
      </div>
      <p className="muted">Placed {formatDateTime(order.createdAt)}</p>

      {note && (
        <div className={`banner ${note.tone}`} role="status">
          {note.text}
        </div>
      )}
      {error && <ErrorMessage title="Could not update this order" error={error} />}

      {(actions.length > 0 || canRetryRefund(order)) && (
        <div className="order-actions">
          {actions.map((a) =>
            a.confirm ? (
              <ConfirmButton
                key={a.status}
                prompt={a.confirm}
                confirmLabel={a.confirmLabel}
                disabled={busy}
                onConfirm={() => run(() => setStatus.mutate(a.status))}
              >
                {a.label}
              </ConfirmButton>
            ) : (
              <button key={a.status} className="btn btn-primary" disabled={busy} onClick={() => run(() => setStatus.mutate(a.status))}>
                {a.label}
              </button>
            )
          )}
          {canRetryRefund(order) && (
            <button className="btn btn-primary" disabled={busy} onClick={() => run(() => retryRefund.mutate())}>
              {retryRefund.isPending ? 'Retrying…' : 'Retry refund'}
            </button>
          )}
        </div>
      )}

      <div className="order-layout">
        <section className="card" aria-labelledby="items-heading">
          <h2 id="items-heading">Items</h2>
          <ul className="order-items-list">
            {order.items.map((item) => (
              <li key={`${item.product}-${item.slug}`}>
                <div className="cart-thumb">
                  <ProductImage image={item.image ? { url: item.image } : null} alt={item.name} size={96} />
                </div>
                <div>
                  <Link to={`/admin/products/${item.product}`}>{item.name}</Link>
                  <p className="muted small">
                    {formatPrice(item.price)} × {item.quantity}
                  </p>
                </div>
                <strong>{formatPrice(item.lineTotal)}</strong>
              </li>
            ))}
          </ul>
        </section>

        <div className="stack">
          <section className="card" aria-labelledby="customer-heading">
            <h2 id="customer-heading">Customer</h2>
            {customer ? (
              <p>
                {customer.name}
                <br />
                <span className="muted">{customer.email}</span>
              </p>
            ) : (
              <p className="muted">This account no longer exists.</p>
            )}
          </section>

          <section className="card" aria-labelledby="payment-heading">
            <h2 id="payment-heading">Payment</h2>
            <dl>
              <dt>Subtotal</dt>
              <dd>{formatPrice(order.subtotal)}</dd>
              <dt>Shipping</dt>
              <dd>{order.shippingFee === 0 ? 'Free' : formatPrice(order.shippingFee)}</dd>
              <dt className="total">Total</dt>
              <dd className="total">{formatPrice(order.totalAmount)}</dd>
              <dt>Status</dt>
              <dd>{paymentInfo(order.payment?.status).label}</dd>
              {order.payment?.razorpayPaymentId && (
                <>
                  <dt>Payment ID</dt>
                  <dd>
                    <code>{order.payment.razorpayPaymentId}</code>
                  </dd>
                </>
              )}
              {order.payment?.refundId && (
                <>
                  <dt>Refund ID</dt>
                  <dd>
                    <code>{order.payment.refundId}</code>
                  </dd>
                </>
              )}
            </dl>
          </section>

          <section className="card" aria-labelledby="addr-heading">
            <h2 id="addr-heading">Ship to</h2>
            <address>
              {order.shippingAddress.fullName}
              <br />
              {order.shippingAddress.line1}
              {order.shippingAddress.line2 && (
                <>
                  <br />
                  {order.shippingAddress.line2}
                </>
              )}
              <br />
              {order.shippingAddress.city}, {order.shippingAddress.state} {order.shippingAddress.postalCode}
              <br />
              Phone: {order.shippingAddress.phone}
            </address>
          </section>
        </div>
      </div>

      <section className="card" aria-labelledby="history-heading">
        <h2 id="history-heading">History</h2>
        <ol className="timeline" aria-label="Order history">
          {order.statusHistory.map((h, i) => (
            <li key={`${h.status}-${i}`}>
              <strong>{statusInfo(h.status).label}</strong>
              <span className="muted small">
                {' '}
                · {formatDateTime(h.at)} · {actorLabel(h.by, customerId)}
              </span>
            </li>
          ))}
        </ol>
      </section>
    </>
  );
}