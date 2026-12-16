import { Link } from 'react-router-dom';
import ConfirmButton from '../components/ConfirmButton';
import { ErrorMessage, PageLoader } from '../components/Feedback';
import ProductImage from '../components/ProductImage';
import QuantityStepper from '../components/QuantityStepper';
import { useCartActions } from '../hooks/mutations';
import { useCart } from '../hooks/queries';
import { usePageTitle } from '../hooks/usePageTitle';
import { FREE_SHIPPING_ABOVE, maxQuantity, shippingFor } from '../lib/cart';
import { formatPrice } from '../lib/format';

function CartLine({ line, actions }) {
  const { busy } = actions;
  // Out of stock ya hataye gaye product ki quantity badalne ka matlab nahi, sirf remove
  const adjustable = line.issue !== 'unavailable' && line.stock > 0;

  return (
    <li className={line.payable ? 'cart-line' : 'cart-line has-issue'}>
      <div className="cart-thumb">
        <ProductImage image={line.image ? { url: line.image } : null} alt={line.name} size={96} />
      </div>

      <div className="cart-info">
        {line.slug ? (
          <Link to={`/products/${encodeURIComponent(line.slug)}`}>{line.name}</Link>
        ) : (
          <span>{line.name}</span>
        )}
        {line.unitPrice > 0 && <p className="muted small">{formatPrice(line.unitPrice)} each</p>}

        {line.issue && (
          <p className="line-issue">
            {line.message}{' '}
            {line.issue === 'insufficient_stock' && (
              <button
                type="button"
                className="link-btn"
                disabled={busy}
                onClick={() =>
                  actions.setQuantity.mutate({ productId: line.productId, quantity: line.stock })
                }
              >
                Reduce to {line.stock}
              </button>
            )}
          </p>
        )}
      </div>

      <div className="cart-qty">
        {adjustable ? (
          <QuantityStepper
            label={line.name}
            value={line.quantity}
            max={maxQuantity(line.stock)}
            disabled={busy}
            // "Exact quantity set karo": double-click par bhi nuksan nahi
            onChange={(quantity) => actions.setQuantity.mutate({ productId: line.productId, quantity })}
          />
        ) : (
          <span className="muted small">Quantity {line.quantity}</span>
        )}
      </div>

      <div className="cart-total">{line.payable ? formatPrice(line.lineTotal) : '—'}</div>

      <button
        type="button"
        className="link-btn"
        disabled={busy}
        aria-label={`Remove ${line.name} from cart`}
        onClick={() => actions.remove.mutate(line.productId)}
      >
        Remove
      </button>
    </li>
  );
}

export default function CartPage() {
  usePageTitle('Your cart');
  const query = useCart({ fresh: true });
  const actions = useCartActions();
  const cart = query.data;

  if (query.isPending) return <PageLoader label="Loading your cart…" />;
  if (query.isError) {
    return <ErrorMessage title="Could not load your cart" error={query.error} onRetry={() => query.refetch()} />;
  }

  if (cart.items.length === 0) {
    return (
      <div className="empty">
        <h1>Your cart is empty</h1>
        <p className="muted">Find something you like and add it to your cart.</p>
        <Link className="btn btn-primary" to="/products">
          Browse products
        </Link>
      </div>
    );
  }

  const shipping = shippingFor(cart.subtotal);
  const canCheckout = !cart.hasIssues && cart.subtotal > 0;
  const toFreeShipping = FREE_SHIPPING_ABOVE - cart.subtotal;

  return (
    <>
      <div className="results-head">
        <div>
          <h1>Your cart</h1>
          <p className="muted">
            {cart.itemCount} {cart.itemCount === 1 ? 'item' : 'items'}
          </p>
        </div>
        <ConfirmButton
          prompt="Remove everything from your cart?"
          confirmLabel="Yes, clear cart"
          disabled={actions.busy}
          onConfirm={() => actions.clear.mutate()}
        >
          Clear cart
        </ConfirmButton>
      </div>

      {actions.error && (
        <div className="alert" role="alert">
          {actions.error.message}
        </div>
      )}

      <div className="cart-layout">
        <ul className="cart-lines">
          {cart.items.map((line) => (
            <CartLine key={line.productId} line={line} actions={actions} />
          ))}
        </ul>

        <aside className="summary card" aria-label="Order summary">
          <h2>Order summary</h2>
          <dl>
            <dt>Subtotal</dt>
            <dd>{formatPrice(cart.subtotal)}</dd>
            <dt>Shipping (estimated)</dt>
            <dd>{shipping === 0 ? 'Free' : formatPrice(shipping)}</dd>
            <dt className="total">Estimated total</dt>
            <dd className="total">{formatPrice(cart.subtotal + shipping)}</dd>
          </dl>

          {cart.subtotal > 0 && toFreeShipping > 0 && (
            <p className="muted small">Add {formatPrice(toFreeShipping)} more for free shipping.</p>
          )}

          {canCheckout ? (
            <Link className="btn btn-primary btn-block" to="/checkout">
              Proceed to checkout
            </Link>
          ) : (
            <>
              <button className="btn btn-primary btn-block" disabled>
                Proceed to checkout
              </button>
              {cart.hasIssues && <p className="muted small">Fix the items marked above to continue.</p>}
            </>
          )}
          <p className="muted small">Prices and availability are confirmed when you place the order.</p>
        </aside>
      </div>
    </>
  );
}