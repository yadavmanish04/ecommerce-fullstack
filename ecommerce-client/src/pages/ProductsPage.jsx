import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ErrorMessage } from '../components/Feedback';
import Pagination from '../components/Pagination';
import ProductGrid, { ProductGridSkeleton } from '../components/ProductGrid';
import { useCategories, useProducts } from '../hooks/queries';
import { usePageTitle } from '../hooks/usePageTitle';
import {
  PAGE_SIZE,
  SORTS,
  hasActiveFilters,
  parsePriceInput,
  readFilters,
  toSearch,
  updateParams,
} from '../lib/productFilters';

// Uncontrolled input + key: URL ka search badle (clear filters, back button) to box khud naye value se bharta hai
function SearchForm({ value, onSearch }) {
  function handleSubmit(e) {
    e.preventDefault();
    const q = String(new FormData(e.currentTarget).get('q') ?? '').trim().slice(0, 100);
    onSearch(q);
  }

  return (
    <form className="search-form" role="search" onSubmit={handleSubmit}>
      <input
        type="search"
        name="q"
        defaultValue={value}
        maxLength={100}
        placeholder="Search products"
        aria-label="Search products"
      />
      <button className="btn btn-primary">Search</button>
    </form>
  );
}

function PriceFilter({ min, max, onApply }) {
  const [error, setError] = useState('');

  function handleSubmit(e) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const lo = parsePriceInput(form.get('min'));
    const hi = parsePriceInput(form.get('max'));

    if (!lo.ok || !hi.ok) return setError('Enter amounts like 500 or 499.50');
    if (lo.value !== null && hi.value !== null && lo.value > hi.value) {
      return setError('Minimum cannot be greater than maximum');
    }

    setError('');
    return onApply(lo.value, hi.value);
  }

  return (
    <form className="price-form" onSubmit={handleSubmit} noValidate>
      <div className="price-inputs">
        <div>
          <label htmlFor="min-price">Min</label>
          <input id="min-price" name="min" inputMode="decimal" defaultValue={min ?? ''} placeholder="0" />
        </div>
        <div>
          <label htmlFor="max-price">Max</label>
          <input id="max-price" name="max" inputMode="decimal" defaultValue={max ?? ''} placeholder="Any" />
        </div>
      </div>
      {error && (
        <small className="error" role="alert">
          {error}
        </small>
      )}
      <button className="btn btn-secondary btn-sm">Apply</button>
    </form>
  );
}

export default function ProductsPage() {
  const [params, setParams] = useSearchParams();
  const filters = useMemo(() => readFilters(params), [params]);
  const categories = useCategories();
  const query = useProducts(filters);
  const { data, isPending, isError, error, isPlaceholderData } = query;

  const hrefFor = (changes) => ({ search: toSearch(updateParams(params, changes)) });
  const apply = (changes) => setParams(updateParams(params, changes));

  const activeCategory = categories.data?.find((c) => c.slug === filters.category);
  const heading = activeCategory?.name ?? 'All products';
  usePageTitle(heading);

  let summary = '';
  if (data && data.items.length > 0) {
    const { page, limit, total } = data.pagination;
    const from = (page - 1) * limit + 1;
    const to = from + data.items.length - 1;
    summary = `Showing ${from}–${to} of ${total} ${total === 1 ? 'product' : 'products'}`;
  }

  let body;
  if (isPending) {
    body = <ProductGridSkeleton count={PAGE_SIZE} />;
  } else if (isError) {
    body = <ErrorMessage title="Could not load products" error={error} onRetry={() => query.refetch()} />;
  } else if (data.items.length === 0) {
    body =
      data.pagination.total > 0 ? (
        <div className="empty">
          <h2>This page does not exist</h2>
          <p className="muted">There are only {data.pagination.totalPages} pages of results.</p>
          <Link className="btn btn-primary" to={hrefFor({ page: null })}>
            Go to the first page
          </Link>
        </div>
      ) : (
        <div className="empty">
          <h2>No products found</h2>
          <p className="muted">Try different keywords or remove some filters.</p>
        </div>
      );
  } else {
    body = (
      <>
        <ProductGrid items={data.items} dimmed={isPlaceholderData} />
        <Pagination
          page={data.pagination.page}
          totalPages={data.pagination.totalPages}
          hrefFor={(p) => hrefFor({ page: p > 1 ? p : null })}
        />
      </>
    );
  }

  return (
    <div className="shop-layout">
      <aside className="filters" aria-label="Filters">
        <section>
          <h2>Category</h2>
          <ul className="filter-list">
            <li>
              <Link to={hrefFor({ category: null })} aria-current={!filters.category ? 'true' : undefined}>
                All products
              </Link>
            </li>
            {(categories.data ?? []).map((c) => (
              <li key={c.id}>
                <Link
                  to={hrefFor({ category: c.slug })}
                  aria-current={filters.category === c.slug ? 'true' : undefined}
                >
                  {c.name}
                </Link>
              </li>
            ))}
          </ul>
          {categories.isError && <p className="muted small">Could not load categories.</p>}
        </section>

        <section>
          <h2>Price (₹)</h2>
          <PriceFilter
            key={`${filters.min}-${filters.max}`}
            min={filters.min}
            max={filters.max}
            onApply={(min, max) => apply({ min, max })}
          />
        </section>
      </aside>

      <section className="results" aria-labelledby="products-heading">
        <div className="results-head">
          <div>
            <h1 id="products-heading">{heading}</h1>
            {filters.search && <p className="muted">Results for “{filters.search}”</p>}
          </div>
          {hasActiveFilters(filters) && (
            <Link className="btn btn-secondary btn-sm" to="/products">
              Clear filters
            </Link>
          )}
        </div>

        <div className="toolbar">
          <SearchForm key={filters.search} value={filters.search} onSearch={(q) => apply({ search: q })} />
          <div className="sort">
            <label htmlFor="sort">Sort by</label>
            <select
              id="sort"
              value={filters.sort}
              onChange={(e) => apply({ sort: e.target.value === 'newest' ? null : e.target.value })}
            >
              {SORTS.map((s) => (
                <option key={s.value} value={s.value}>
                  {s.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        {summary && (
          <p className="muted" role="status">
            {summary}
          </p>
        )}
        {body}
      </section>
    </div>
  );
}