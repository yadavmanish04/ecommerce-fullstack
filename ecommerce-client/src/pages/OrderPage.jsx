import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import ConfirmButton from '../components/ConfirmButton';
import { ErrorMessage, PageLoader } from '../components/Feedback';
import ProductImage from '../components/ProductImage';
import StatusBadge from '../components/StatusBadge';
import { useCancelOrder } from '../hooks/mutations';
import { useOrder } from '../hooks/queries';
import { useNow } from '../hooks/useNow';
import { usePageTitle } from '../hooks/usePageTitle';
import { usePayment } from '../hooks/usePayment';
import { formatDateTime, formatPrice } from '../lib/format';
import { canCancel, canPay, orderBanner, orderShortId, paymentInfo, statusInfo } from '../lib/orders';
import NotFoundPage from './NotFoundPage';

const CONFIRM_WINDOW_MS = 90_000; // payment confirm hone ka itna intezaar
const PAY_LABEL = {
  starting: 'Opening payment…',
  open: 'Waiting for payment…',
  verifying: 'Confirming payment…',
};

export default function OrderPage() {
  const { id } = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  // Checkout se aaya "autoPay" ek baar padho (history se baad mein hata denge)
  const [entry] = useState(() => ({ autoPay: Boolean(location.state?.autoPay) }));
  const [pollUntil, setPollUntil] = useState(0);

  const query = useOrder(id, { pollUntil });
  const order = query.data;
  const cancel = useCancelOrder(id);

  const payment = usePayment({
    onPaid: (paidOrder) => {
      queryClient.setQueryData(['order', id], paidOrder);
      queryClient.invalidateQueries({ queryKey: ['orders'] });
    },
    // Verify ka jawab nahi mila: paisa kata ho sakta hai. Status poll karo, webhook paid kar dega
    onUnconfirmed: () => {
      setPollUntil(Date.now() + CONFIRM_WINDOW_MS);
      queryClient.invalidateQueries({ queryKey: ['order', id] });
    },
    onError: () => queryClient.invalidateQueries({ queryKey: ['order', id] }),
  });
  const { pay } = payment;

  const pending = order?.status === 'pending_payment';
  const now = useNow(1000, pending); // countdown sirf pending order par tick karta hai

  // Checkout ke baad popup apne aap kholo. Ref guard: ek hi baar
  const autoPayDone = useRef(false);
  useEffect(() => {
    if (!entry.autoPay || autoPayDone.current || !order) return;
    autoPayDone.current = true;
    navigate(location.pathname, { replace: true, state: null }); // refresh par popup dobara na khule
    if (canPay(order, Date.now())) pay(order.id);
  }, [entry.autoPay, order, pay, navigate, location.pathname]);

  usePageTitle(order ? `Order #${orderShortId(order.id)}` : 'Order');

  if (query.isPending) return <PageLoader label="Loading your order…" />;
  if (query.isError && !order) {
    return query.error.status === 404 ? (
      <NotFoundPage title="Order not found" message="This order does not exist or belongs to another account." />
    ) : (
      <ErrorMessage title="Could not load this order" error={query.error} onRetry={() => query.refetch()} />
    );
  }

  const confirming = pending && pollUntil > now;
  const waitedOut = pending && pollUntil > 0 && pollUntil <= now;
  const banner = orderBanner(order, { now, confirming });
  const payable = canPay(order, now) && !confirming;

  return (
    <>
      <nav className="breadcrumbs" aria-label="Breadcrumb">
        <Link to="/orders">My orders</Link>
        <span aria-hidden="true"> / </span>
        <span>Order #{orderShortId(order.id)}</span>
      </nav>

      <div className="order-head">
        <h1>Order #{orderShortId(order.id)}</h1>
        <StatusBadge status={order.status} />
        <button type="button" className="link-btn" onClick={() => query.refetch()} disabled={query.isFetching}>
          {query.isFetching ? 'Refreshing…' : 'Refresh status'}
        </button>
      </div>
      <p className="muted">Placed {formatDateTime(order.createdAt)}</p>

      <div className={`banner ${banner.tone}`} role="status">
        <strong>{banner.title}</strong>
        {banner.text && <p>{banner.text}</p>}
      </div>

      {waitedOut && (
        <div className="banner warn" role="status">
          <strong>We have not received confirmation yet</strong>
          <p>
            If money was deducted, it will be confirmed shortly or refunded automatically. You can refresh the
            status above.
          </p>
        </div>
      )}
      {payment.notice && (
        <div className="banner warn" role="status">
          {payment.notice}
        </div>
      )}
      {payment.error && <ErrorMessage title="Payment problem" error={payment.error} />}
      {cancel.error && <ErrorMessage title="Could not cancel this order" error={cancel.error} />}

      {(payable || canCancel(order)) && (
        <div className="order-actions">
          {payable && (
            <button className="btn btn-primary" onClick={() => pay(order.id)} disabled={payment.busy}>
              {PAY_LABEL[payment.phase] ?? `Pay ${formatPrice(order.totalAmount)}`}
            </button>
          )}
          {canCancel(order) && (
            <ConfirmButton
              prompt="Cancel this order?"
              confirmLabel="Yes, cancel order"
              disabled={cancel.isPending || payment.busy}
              onConfirm={() => cancel.mutate()}
            >
              Cancel order
            </ConfirmButton>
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
                  <Link to={`/products/${encodeURIComponent(item.slug)}`}>{item.name}</Link>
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
          <section className="card" aria-labelledby="total-heading">
            <h2 id="total-heading">Payment</h2>
            <dl>
              <dt>Subtotal</dt>
              <dd>{formatPrice(order.subtotal)}</dd>
              <dt>Shipping</dt>
              <dd>{order.shippingFee === 0 ? 'Free' : formatPrice(order.shippingFee)}</dd>
              <dt className="total">Total</dt>
              <dd className="total">{formatPrice(order.totalAmount)}</dd>
              <dt>Payment status</dt>
              <dd>{paymentInfo(order.payment?.status).label}</dd>
              {order.payment?.paidAt && (
                <>
                  <dt>Paid on</dt>
                  <dd>{formatDateTime(order.payment.paidAt)}</dd>
                </>
              )}
            </dl>
          </section>

          <section className="card" aria-labelledby="addr-heading">
            <h2 id="addr-heading">Shipping address</h2>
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
        <ol className="timeline">
          {order.statusHistory.map((h, i) => (
            <li key={`${h.status}-${i}`}>
              <strong>{statusInfo(h.status).label}</strong>
              <span className="muted small">
                {' '}
                · {formatDateTime(h.at)}
                {h.by === null ? ' · automatic' : ''}
              </span>
            </li>
          ))}
        </ol>
      </section>
    </>
  );
}