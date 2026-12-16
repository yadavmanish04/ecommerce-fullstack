import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ErrorMessage, PageLoader } from '../components/Feedback';
import Field from '../components/Field';
import { useAuth } from '../context/AuthContext';
import { refreshCatalog } from '../hooks/mutations';
import { useCart } from '../hooks/queries';
import { usePageTitle } from '../hooks/usePageTitle';
import { api } from '../lib/api';
import { emptyCart, shippingFor } from '../lib/cart';
import { formatPrice } from '../lib/format';
import { createKeyKeeper, fingerprintOf } from '../lib/idempotency';
import { EMPTY_ADDRESS, addressErrorsFrom, cleanAddress, validateAddress } from '../lib/validation';

export default function CheckoutPage() {
  usePageTitle('Checkout');
  const { user } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const query = useCart({ fresh: true });

  const [keeper] = useState(createKeyKeeper);
  const inFlight = useRef(false); // click par turant lock: state ke re-render ka intezaar nahi
  const [values, setValues] = useState(() => ({ ...EMPTY_ADDRESS, fullName: user?.name ?? '' }));
  const [clientErrors, setClientErrors] = useState({});

  const placeOrder = useMutation({
    mutationFn: (address) => api.createOrder(address, keeper.keyFor(fingerprintOf(address))),
    onSuccess: (order) => {
      keeper.reset(); // order ban gaya: agla checkout nayi key se
      queryClient.setQueryData(['cart'], emptyCart()); // server ne cart khali kar diya
      queryClient.setQueryData(['order', order.id], order);
      queryClient.invalidateQueries({ queryKey: ['orders'] });
      refreshCatalog(queryClient); // stock kam hua
      // Payment order page par hoga. replace: back dabane par khali checkout par na aayein
      navigate(`/orders/${order.id}`, { replace: true, state: { autoPay: true } });
    },
    onError: (err) => {
      // 409/400: cart mein kuch badal gaya (stock, price), to sach dobara lo
      if (err.status === 409 || err.status === 400) {
        queryClient.invalidateQueries({ queryKey: ['cart'] });
      }
    },
    onSettled: () => {
      inFlight.current = false;
    },
  });

  if (query.isPending) return <PageLoader label="Preparing checkout…" />;
  if (query.isError) {
    return <ErrorMessage title="Could not load your cart" error={query.error} onRetry={() => query.refetch()} />;
  }

  const cart = query.data;
  if (cart.items.length === 0) {
    return (
      <div className="empty">
        <h1>Your cart is empty</h1>
        <p className="muted">Add something to your cart before checking out.</p>
        <Link className="btn btn-primary" to="/products">
          Browse products
        </Link>
      </div>
    );
  }

  const blocked = cart.hasIssues;
  const shipping = shippingFor(cart.subtotal);
  const total = cart.subtotal + shipping;

  const error = placeOrder.error;
  const serverFieldErrors = addressErrorsFrom(error);
  const errors = { ...serverFieldErrors, ...clientErrors };
  const showGeneric = error && Object.keys(serverFieldErrors).length === 0;
  const problems = error?.status === 409 && Array.isArray(error.details) ? error.details : [];
  const nameOf = (p) => p.name ?? cart.items.find((l) => l.productId === p.productId)?.name ?? 'An item';

  function handleChange(e) {
    const { name, value } = e.target;
    setValues((prev) => ({ ...prev, [name]: value }));
    setClientErrors((prev) => (prev[name] ? { ...prev, [name]: undefined } : prev));
    if (placeOrder.isError) placeOrder.reset();
  }

  function handleSubmit(e) {
    e.preventDefault();
    if (inFlight.current || blocked) return;

    const found = validateAddress(values);
    setClientErrors(found);
    if (Object.keys(found).length > 0) return;

    inFlight.current = true;
    placeOrder.mutate(cleanAddress(values));
  }

  const field = (name, label, props = {}) => (
    <Field id={name} name={name} label={label} value={values[name]} onChange={handleChange} error={errors[name]} {...props} />
  );

  return (
    <>
      <h1>Checkout</h1>

      {blocked && (
        <div className="alert" role="alert">
          <strong>Some items in your cart need your attention</strong>
          <p>
            <Link to="/cart">Review your cart</Link> and fix them before placing the order.
          </p>
        </div>
      )}

      <div className="cart-layout">
        <form className="card" onSubmit={handleSubmit} noValidate>
          <fieldset className="plain">
            <legend>Shipping address</legend>
            {field('fullName', 'Full name', { autoComplete: 'name', maxLength: 80 })}
            {field('phone', 'Phone', { type: 'tel', inputMode: 'numeric', autoComplete: 'tel-national', maxLength: 10, hint: '10-digit mobile number' })}
            {field('line1', 'Address line 1', { autoComplete: 'address-line1', maxLength: 120 })}
            {field('line2', 'Address line 2 (optional)', { autoComplete: 'address-line2', maxLength: 120 })}
            {field('city', 'City', { autoComplete: 'address-level2', maxLength: 60 })}
            {field('state', 'State', { autoComplete: 'address-level1', maxLength: 60 })}
            {field('postalCode', 'PIN code', { inputMode: 'numeric', autoComplete: 'postal-code', maxLength: 6 })}
          </fieldset>

          {showGeneric && (
            <div className="alert" role="alert">
              <strong>{error.message}</strong>
              {problems.length > 0 && (
                <ul>
                  {problems.map((p) => (
                    <li key={`${p.productId}-${p.issue}`}>
                      {nameOf(p)}: {p.message}
                    </li>
                  ))}
                </ul>
              )}
              {error.status === 409 && (
                <p>
                  <Link to="/cart">Go to your cart</Link> to fix this.
                </p>
              )}
              {error.requestId && <p className="muted small">Reference: {error.requestId}</p>}
            </div>
          )}

          <button className="btn btn-primary btn-block" disabled={placeOrder.isPending || blocked}>
            {placeOrder.isPending ? 'Placing your order…' : `Place order · ${formatPrice(total)}`}
          </button>
          <p className="muted small">You will pay on the next screen (UPI, cards, netbanking) via Razorpay.</p>
        </form>

        <aside className="summary card" aria-label="Order summary">
          <h2>Your items</h2>
          <ul className="mini-lines">
            {cart.items.map((l) => (
              <li key={l.productId}>
                <span>
                  {l.name} × {l.quantity}
                </span>
                <span>{l.payable ? formatPrice(l.lineTotal) : '—'}</span>
              </li>
            ))}
          </ul>
          <dl>
            <dt>Subtotal</dt>
            <dd>{formatPrice(cart.subtotal)}</dd>
            <dt>Shipping (estimated)</dt>
            <dd>{shipping === 0 ? 'Free' : formatPrice(shipping)}</dd>
            <dt className="total">Total</dt>
            <dd className="total">{formatPrice(total)}</dd>
          </dl>
          <p className="muted small">The final amount is confirmed by the server when the order is placed.</p>
        </aside>
      </div>
    </>
  );
}