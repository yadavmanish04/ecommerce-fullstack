import { Link } from 'react-router-dom';
import { ErrorMessage } from '../components/Feedback';
import ProductGrid, { ProductGridSkeleton } from '../components/ProductGrid';
import { useCategories, useProducts } from '../hooks/queries';
import { usePageTitle } from '../hooks/usePageTitle';
import { DEFAULT_FILTERS } from '../lib/productFilters';

export default function HomePage() {
  usePageTitle();
  const categories = useCategories();
  const latest = useProducts(DEFAULT_FILTERS, 4);

  return (
    <>
      <section className="hero">
        <h1>Everything you need, delivered.</h1>
        <p>Browse the catalogue, find what you like and check out in a few clicks.</p>
        <Link className="btn btn-primary" to="/products">
          Shop all products
        </Link>
      </section>

      {categories.data?.length > 0 && (
        <section aria-labelledby="cat-heading">
          <h2 id="cat-heading">Shop by category</h2>
          <div className="chips">
            {categories.data.map((c) => (
              <Link
                key={c.id}
                className="chip"
                to={{ pathname: '/products', search: `?category=${encodeURIComponent(c.slug)}` }}
              >
                {c.name}
              </Link>
            ))}
          </div>
        </section>
      )}

      <section aria-labelledby="new-heading">
        <h2 id="new-heading">New arrivals</h2>
        {latest.isPending ? (
          <ProductGridSkeleton count={4} />
        ) : latest.isError ? (
          <ErrorMessage title="Could not load products" error={latest.error} onRetry={() => latest.refetch()} />
        ) : (
          <ProductGrid items={latest.data.items} />
        )}
      </section>
    </>
  );
}