import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import ImageManager from '../../components/admin/ImageManager';
import ProductForm from '../../components/admin/ProductForm';
import { ErrorMessage, PageLoader } from '../../components/Feedback';
import { useCreateProduct, useUpdateProduct } from '../../hooks/adminMutations';
import { useAdminProduct } from '../../hooks/adminQueries';
import { useCategories } from '../../hooks/queries';
import { usePageTitle } from '../../hooks/usePageTitle';
import NotFoundPage from '../NotFoundPage';

function ProductScreen({ id }) {
  const isNew = !id;
  const navigate = useNavigate();
  const location = useLocation();

  const categories = useCategories();
  const query = useAdminProduct(id); // id nahi ho to query chalti hi nahi
  const create = useCreateProduct();
  const update = useUpdateProduct(id);

  // Component har id par naya banta hai (neeche wrapper dekho), isliye ye sirf ek baar padhna sahi hai
  const [justCreated] = useState(() => Boolean(location.state?.created));
  const [baseline, setBaseline] = useState(null); // save ke baad: { product, n }
  const [dirty, setDirty] = useState(false);
  const [message, setMessage] = useState('');

  usePageTitle(isNew ? 'New product · Admin' : query.data ? `${query.data.name} · Admin` : 'Product · Admin');

  // Likha hua save nahi hua aur tab band ho raha hai: browser pooch lega
  useEffect(() => {
    if (!dirty) return undefined;
    const warn = (e) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  if (categories.isPending) return <PageLoader />;
  if (categories.isError) {
    return <ErrorMessage title="Could not load categories" error={categories.error} onRetry={() => categories.refetch()} />;
  }

  function markDirty() {
    setDirty(true);
    setMessage('');
    if (create.isError) create.reset(); // likhna shuru kiya: purani server error hata do
    if (update.isError) update.reset();
  }

  const noCategories = categories.data.length === 0 && (
    <div className="alert" role="alert">
      <strong>Create a category first</strong>
      <p>
        A product needs a category. <Link to="/admin/categories">Go to categories</Link>
      </p>
    </div>
  );

  // ---------- Naya product ----------
  if (isNew) {
    return (
      <>
        <nav className="breadcrumbs" aria-label="Breadcrumb">
          <Link to="/admin/products">Products</Link>
          <span aria-hidden="true"> / </span>
          <span>New</span>
        </nav>
        <h1>New product</h1>
        {noCategories}
        <div className="card">
          <ProductForm
            categories={categories.data}
            submitting={create.isPending}
            error={create.error}
            onDirty={markDirty}
            onSubmit={(payload) =>
              create.mutate(payload, {
                onSuccess: (product) => {
                  setDirty(false);
                  // replace: back dabane par khali form nahi, list par jayein
                  navigate(`/admin/products/${product.id}`, { replace: true, state: { created: true } });
                },
              })
            }
          />
        </div>
        <p className="muted small">You can add images right after the product is created.</p>
      </>
    );
  }

  // ---------- Edit ----------
  if (query.isPending) return <PageLoader label="Loading product…" />;
  if (query.isError && !query.data) {
    return query.error.status === 404 ? (
      <NotFoundPage title="Product not found" message="This product does not exist." />
    ) : (
      <ErrorMessage title="Could not load this product" error={query.error} onRetry={() => query.refetch()} />
    );
  }

  const product = query.data;
  const current = baseline ?? { product, n: 0 };

  return (
    <>
      <nav className="breadcrumbs" aria-label="Breadcrumb">
        <Link to="/admin/products">Products</Link>
        <span aria-hidden="true"> / </span>
        <span>{product.name}</span>
      </nav>

      <div className="order-head">
        <h1>{product.name}</h1>
        {!product.isActive && <span className="badge danger">Hidden</span>}
        {product.isActive && (
          <Link to={`/products/${encodeURIComponent(product.slug)}`} className="small">
            View in shop
          </Link>
        )}
      </div>

      {justCreated && (
        <div className="banner ok" role="status">
          <strong>Product created.</strong> Add images below so it looks good in the shop.
        </div>
      )}
      {message && (
        <div className="banner ok" role="status">
          {message}
        </div>
      )}
      {noCategories}

      <div className="admin-two-col wide-left">
        <section className="card" aria-labelledby="details-heading">
          <h2 id="details-heading">Details</h2>
          {/* key = baseline number: save ke baad form naye baseline se dobara mount hota hai */}
          <ProductForm
            key={current.n}
            product={current.product}
            categories={categories.data}
            submitting={update.isPending}
            error={update.error}
            onDirty={markDirty}
            onSubmit={(patch) =>
              update.mutate(patch, {
                onSuccess: (saved) => {
                  setBaseline((b) => ({ product: saved, n: (b?.n ?? 0) + 1 }));
                  setDirty(false);
                  setMessage('Changes saved.');
                },
              })
            }
          />
        </section>

        <section className="card" aria-labelledby="images-heading">
          <h2 id="images-heading">Images</h2>
          <ImageManager product={product} />
        </section>
      </div>
    </>
  );
}

// key = id: /new, /p1, /p2 har ek ka alag, naya component.
// Isse purana state (banner, baseline, unsaved flag) ek page se doosre par kabhi nahi chipakta
export default function AdminProductFormPage() {
  const { id } = useParams();
  return <ProductScreen key={id ?? 'new'} id={id} />;
}