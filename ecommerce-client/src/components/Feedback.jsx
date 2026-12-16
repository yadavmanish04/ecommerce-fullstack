export function PageLoader({ label = 'Loading…' }) {
  return (
    <p className="loader" role="status">
      {label}
    </p>
  );
}

export function ErrorMessage({ error, onRetry, title = 'Something went wrong' }) {
  const wait =
    error?.status === 429 && error?.retryAfter ? ` Try again in ${error.retryAfter} seconds.` : '';

  return (
    <div className="alert" role="alert">
      <strong>{title}</strong>
      <p>
        {error?.message || 'Unexpected error'}
        {wait}
      </p>
      {error?.requestId && <p className="muted small">Reference: {error.requestId}</p>}
      {onRetry && (
        <button className="btn btn-secondary btn-sm" onClick={() => onRetry()}>
          Try again
        </button>
      )}
    </div>
  );
}