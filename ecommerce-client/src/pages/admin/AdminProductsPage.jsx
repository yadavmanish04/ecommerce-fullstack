import { useMemo } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import ConfirmButton from '../../components/ConfirmButton';
import { ErrorMessage, PageLoader } from '../../components/Feedback';
import Pagination from '../../components/Pagination';
import ProductImage from '../../components/ProductImage';
import { useSetProductActive } from '../../hooks/adminMutations';
import { useAdminProducts } from '../../hooks/adminQueries';
import { useCategories } from '../../hooks/queries';
import { usePageTitle } from '../../hooks/usePageTitle';
import { ADMIN_PRODUCT_SORTS, PRODUCT_STATUS_FILTERS, readAdminProductFilters } from '../../lib/admin';
import { formatPrice } from '../../lib/format';
import { toSearch, updateParams } from '../../lib/productFilters';

function SearchForm({ value, onSearch }) {
  function handleSubmit(e) {
    e.preventDefault();
    onSearch(String(new FormData(e.currentTarget).get('q') ?? '').trim().slice(0, 100));
  }

  return (
    <form className="search-form" role="search" onSubmit={handleSubmit}>
      <input type="search" name="q" defaultValue={value} maxLength={100} placeholder="Search products" aria-label="Search products" />
      <button className="btn btn-primary">Search</button>
    </form>
  );
}

export default function AdminProductsPage() {
  usePageTitle('Products · Admin');
  const [params, setParams] = useSearchParams();
  const filters = useMemo(() => readAdminProductFilters(params), [params]);
  const categories = useCategories();
  const query = useAdminProducts(filters);
  const toggle = useSetProductActive();
  const { data } = query;

  const apply = (changes) => setParams(updateParams(params, changes));
  const hrefFor = (changes) => ({ search: toSearch(updateParams(params, changes)) });
  const pendingId = toggle.isPending ? toggle.variables?.id : null;
  const filtered = Boolean(filters.search || filters.category || filters.status !== 'all');

  let body;
  if (query.isPending) {
    body = <PageLoader label="Loading products…" />;
  } else if (query.isError) {
    body = <ErrorMessage title="Could not load products" error={query.error} onRetry={() => query.refetch()} />;
  } else if (data.items.length === 0) {
    body =
      data.pagination.total > 0 ? (
        <div className="empty">
          <h2>This page does not exist</h2>
          <Link className="btn btn-primary" to={hrefFor({ page: null })}>
            Go to the first page
          </Link>
        </div>
      ) : (
        <div className="empty">
          <h2>{filtered ? 'No products match these filters' : 'No products yet'}</h2>
          {!filtered && (
            <Link className="btn btn-primary" to="/admin/products/new">
              Add your first product
            </Link>
          )}
        </div>
      );
  } else {
    const { page, limit, total } = data.pagination;
    const from = (page - 1) * limit + 1;

    body = (
      <>
        <p className="muted" role="status">
          Showing {from}–{from + data.items.length - 1} of {total} {total === 1 ? 'product' : 'products'}
        </p>

        <div className={query.isPlaceholderData ? 'table-wrap dimmed' : 'table-wrap'}>
          <table className="table">
            <caption className="visually-hidden">Products</caption>
            <thead>
              <tr>
                <th scope="col">Product</th>
                <th scope="col">Category</th>
                <th scope="col" className="num">Price</th>
                <th scope="col" className="num">Stock</th>
                <th scope="col">Status</th>
                <th scope="col">
                  <span className="visually-hidden">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {data.items.map((p) => {
                const busy = pendingId === p.id;
                return (
                  <tr key={p.id}>
                    <td>
                      <div className="cell-product">
                        <ProductImage image={p.images?.[0]} alt="" size={48} />
                        <Link to={`/admin/products/${p.id}`}>{p.name}</Link>
                      </div>
                    </td>
                    <td>{p.category?.name ?? '—'}</td>
                    <td className="num">{formatPrice(p.price)}</td>
                    <td className="num">
                      {p.stock <= 5 ? <span className="warn-text">{p.stock}</span> : p.stock}
                    </td>
                    <td>
                      <span className={p.isActive ? 'badge ok' : 'badge danger'}>{p.isActive ? 'Active' : 'Hidden'}</span>
                    </td>
                    <td className="actions">
                      <Link className="btn btn-secondary btn-sm" to={`/admin/products/${p.id}`} aria-label={`Edit ${p.name}`}>
                        Edit
                      </Link>
                      {p.isActive ? (
                        <ConfirmButton
                          prompt="Hide this product from the shop?"
                          confirmLabel="Yes, hide"
                          disabled={busy}
                          onConfirm={() => toggle.mutate({ id: p.id, active: false })}
                        >
                          Hide
                        </ConfirmButton>
                      ) : (
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          disabled={busy}
                          onClick={() => toggle.mutate({ id: p.id, active: true })}
                        >
                          Restore
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <Pagination page={page} totalPages={data.pagination.totalPages} hrefFor={(p) => hrefFor({ page: p > 1 ? p : null })} />
      </>
    );
  }

  return (
    <>
      <div className="results-head">
        <h1>Products</h1>
        <Link className="btn btn-primary" to="/admin/products/new">
          New product
        </Link>
      </div>

      <div className="toolbar">
        <SearchForm key={filters.search} value={filters.search} onSearch={(q) => apply({ search: q })} />

        <div className="sort">
          <label htmlFor="status">Status</label>
          <select id="status" value={filters.status} onChange={(e) => apply({ status: e.target.value === 'all' ? null : e.target.value })}>
            {PRODUCT_STATUS_FILTERS.map((s) => (
              <option key={s.value} value={s.value}>
                {s.label}
              </option>
            ))}
          </select>
        </div>

        <div className="sort">
          <label htmlFor="category">Category</label>
          <select id="category" value={filters.category} onChange={(e) => apply({ category: e.target.value })}>
            <option value="">All categories</option>
            {(categories.data ?? []).map((c) => (
              <option key={c.id} value={c.slug}>
                {c.name}
              </option>
            ))}
          </select>
        </div>

        <div className="sort">
          <label htmlFor="sort">Sort by</label>
          <select id="sort" value={filters.sort} onChange={(e) => apply({ sort: e.target.value === 'newest' ? null : e.target.value })}>
            {ADMIN_PRODUCT_SORTS.map((s) => (
              <option key={s.value} value={s.value}>
                {s.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      {toggle.error && (
        <div className="alert" role="alert">
          {toggle.error.message}
        </div>
      )}
      {body}
    </>
  );
}