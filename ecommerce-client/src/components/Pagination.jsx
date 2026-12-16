import { Link } from 'react-router-dom';
import { pageWindow } from '../lib/productFilters';

export default function Pagination({ page, totalPages, hrefFor }) {
  if (totalPages <= 1) return null;

  return (
    <nav className="pagination" aria-label="Pagination">
      {page > 1 ? (
        <Link to={hrefFor(page - 1)} rel="prev">
          Previous
        </Link>
      ) : (
        <span className="disabled" aria-disabled="true">
          Previous
        </span>
      )}

      {pageWindow(page, totalPages).map((p, i) =>
        p === 'gap' ? (
          <span key={`gap-${i}`} className="gap" aria-hidden="true">
            …
          </span>
        ) : (
          <Link
            key={p}
            to={hrefFor(p)}
            className={p === page ? 'active' : undefined}
            aria-current={p === page ? 'page' : undefined}
          >
            {p}
          </Link>
        )
      )}

      {page < totalPages ? (
        <Link to={hrefFor(page + 1)} rel="next">
          Next
        </Link>
      ) : (
        <span className="disabled" aria-disabled="true">
          Next
        </span>
      )}
    </nav>
  );
}