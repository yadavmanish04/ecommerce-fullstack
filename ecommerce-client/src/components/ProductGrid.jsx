import ProductCard from './ProductCard';

export default function ProductGrid({ items, dimmed = false }) {
  return (
    <div className={dimmed ? 'grid dimmed' : 'grid'} aria-busy={dimmed}>
      {items.map((product) => (
        <ProductCard key={product.id} product={product} />
      ))}
    </div>
  );
}

export function ProductGridSkeleton({ count = 8 }) {
  return (
    <>
      <p className="visually-hidden" role="status">
        Loading products…
      </p>
      <div className="grid" aria-hidden="true">
        {Array.from({ length: count }, (_, i) => (
          <div key={i} className="skeleton-card">
            <div className="skeleton skeleton-img" />
            <div className="skeleton skeleton-line" />
            <div className="skeleton skeleton-line short" />
          </div>
        ))}
      </div>
    </>
  );
}