import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import AddToCart from '../components/AddToCart';
import { ErrorMessage, PageLoader } from '../components/Feedback';
import ProductImage from '../components/ProductImage';
import { useProduct } from '../hooks/queries';
import { usePageTitle } from '../hooks/usePageTitle';
import { formatPrice, stockInfo } from '../lib/format';
import NotFoundPage from './NotFoundPage';

function Gallery({ images, name }) {
  const [index, setIndex] = useState(0);
  const current = images[index] ?? null;

  return (
    <div className="gallery">
      <div className="gallery-main">
        {/* key: image badalne par ProductImage naya bane (purana "failed" state na chipke) */}
        <ProductImage key={current?.id ?? 'none'} image={current} alt={name} size={800} crop="limit" priority className="contain" />
      </div>

      {images.length > 1 && (
        <ul className="thumbs" aria-label="Product images">
          {images.map((img, i) => (
            <li key={img.id}>
              <button
                type="button"
                className={i === index ? 'thumb active' : 'thumb'}
                onClick={() => setIndex(i)}
                aria-label={`Show image ${i + 1} of ${images.length}`}
                aria-pressed={i === index}
              >
                <ProductImage image={img} alt="" size={96} />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export default function ProductPage() {
  const { slug } = useParams();
  const query = useProduct(slug);
  const product = query.data;

  usePageTitle(product?.name ?? (query.error?.status === 404 ? 'Product not found' : undefined));

  if (query.isPending) return <PageLoader label="Loading product…" />;

  if (query.isError) {
    return query.error.status === 404 ? (
      <NotFoundPage title="Product not found" message="This product does not exist or is no longer available." />
    ) : (
      <ErrorMessage title="Could not load this product" error={query.error} onRetry={() => query.refetch()} />
    );
  }

  const stock = stockInfo(product.stock);

  return (
    <>
      <nav className="breadcrumbs" aria-label="Breadcrumb">
        <Link to="/products">Products</Link>
        {product.category && (
          <>
            <span aria-hidden="true"> / </span>
            <Link to={{ pathname: '/products', search: `?category=${encodeURIComponent(product.category.slug)}` }}>
              {product.category.name}
            </Link>
          </>
        )}
      </nav>

      <div className="product-detail">
        <Gallery key={product.id} images={product.images ?? []} name={product.name} />

        <div className="info">
          <h1>{product.name}</h1>
          <p className="price-lg">{formatPrice(product.price)}</p>
          <p>
            <span className={`badge ${stock.tone}`}>{stock.label}</span>
          </p>
          {product.description && <p className="description">{product.description}</p>}
          <AddToCart product={product} />
        </div>
      </div>
    </>
  );
}