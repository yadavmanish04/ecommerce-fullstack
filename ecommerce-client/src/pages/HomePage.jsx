import { Link } from 'react-router-dom';
import { ErrorMessage } from '../components/Feedback';
import ProductGrid, { ProductGridSkeleton } from '../components/ProductGrid';
import { useCategories, useProducts } from '../hooks/queries';
import { usePageTitle } from '../hooks/usePageTitle';
import { DEFAULT_FILTERS } from '../lib/productFilters';



function CategoryRow({ category }) {
  const products = useProducts({ ...DEFAULT_FILTERS, category: category.slug }, 8);

  if (products.isPending) return <ProductGridSkeleton count={4} />;
  if (products.isError) {
    return <ErrorMessage title={`Could not load ${category.name}`} error={products.error} onRetry={() => products.refetch()} />;
  }
  if (products.data.items.length === 0) return null;

  return (
    <section aria-labelledby={`row-${category.slug}`}>
      <div className="section-head" style={{ marginTop: '2.5rem' }}>
        <h2 id={`row-${category.slug}`}>{category.name}</h2>
        <Link to={{ pathname: '/products', search: `?category=${encodeURIComponent(category.slug)}` }}>
          View all →
        </Link>
      </div>
      <ProductGrid items={products.data.items} />
    </section>
  );
}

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
      {categories.data?.map((c) => (
  <CategoryRow key={c.id} category={c} />
))}
    </>
  );
}