import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useCartActions } from '../hooks/mutations';
import { useCart } from '../hooks/queries';
import { maxQuantity, quantityInCart } from '../lib/cart';

export default function AddToCart({ product }) {
  const { user, status } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const cart = useCart();
  const actions = useCartActions();
  const [wanted, setWanted] = useState(1);
  const [added, setAdded] = useState(false);

  const inCart = quantityInCart(cart.data, product.id);
  const room = Math.max(0, maxQuantity(product.stock) - inCart); // abhi kitni aur jodi ja sakti hain
  const quantity = Math.min(wanted, Math.max(room, 1));
  const outOfStock = product.stock <= 0;

  function handleAdd() {
    if (!user) {
      // Login ke baad isi product page par wapas
      navigate('/login', { state: { from: location } });
      return;
    }
    setAdded(false);
    actions.add.mutate({ productId: product.id, quantity }, { onSuccess: () => setAdded(true) });
  }

  return (
    <div className="add-to-cart">
      {room > 0 && (
        <div className="qty-select">
          <label htmlFor="qty">Quantity</label>
          <select
            id="qty"
            value={quantity}
            disabled={actions.busy}
            onChange={(e) => {
              setWanted(Number(e.target.value));
              setAdded(false);
            }}
          >
            {Array.from({ length: room }, (_, i) => i + 1).map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </div>
      )}

      <button
        className="btn btn-primary"
        onClick={handleAdd}
        disabled={room === 0 || status === 'loading' || actions.busy}
      >
        {outOfStock ? 'Out of stock' : actions.busy ? 'Adding…' : 'Add to cart'}
      </button>

      {!outOfStock && room === 0 && (
        <p className="muted small">You already have the maximum quantity in your cart.</p>
      )}
      {!user && status !== 'loading' && !outOfStock && (
        <p className="muted small">You will be asked to log in first.</p>
      )}
      {added && (
        <p role="status">
          Added to cart. <Link to="/cart">View cart</Link>
        </p>
      )}
      {actions.error && (
        <p className="error" role="alert">
          {actions.error.message}
        </p>
      )}
    </div>
  );
}

