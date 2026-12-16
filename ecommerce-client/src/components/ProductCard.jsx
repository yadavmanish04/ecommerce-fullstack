import { Link } from 'react-router-dom';
import { formatPrice, stockInfo } from '../lib/format';
import ProductImage from './ProductImage';

export default function ProductCard({ product }) {
  const stock = stockInfo(product.stock);

  return (
    <article className="product-card">
      <Link to={`/products/${encodeURIComponent(product.slug)}`} className="product-link">
        <ProductImage image={product.images?.[0]} alt={product.name} size={400} />
        <div className="product-body">
          {product.category?.name && <p className="muted small">{product.category.name}</p>}
          <h3>{product.name}</h3>
          <p className="price">{formatPrice(product.price)}</p>
          <span className={`badge ${stock.tone}`}>{stock.label}</span>
        </div>
      </Link>
    </article>
  );
}