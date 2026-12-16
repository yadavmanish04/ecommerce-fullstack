import { stockInfo } from '../lib/format';

export default function AddToCart({ product }) {
  const stock = stockInfo(product.stock);

  return (
    <div className="add-to-cart">
      <button className="btn btn-primary" disabled>
        {stock.inStock ? 'Add to cart' : 'Out of stock'}
      </button>
      <p className="muted small">Cart and checkout arrive in Phase 10B.</p>
    </div>
  );
}