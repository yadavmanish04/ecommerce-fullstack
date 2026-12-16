import { useState } from 'react';

export default function ConfirmButton({
  children,
  prompt = 'Are you sure?',
  confirmLabel = 'Yes',
  onConfirm,
  disabled = false,
  className = 'btn btn-secondary btn-sm',
}) {
  const [asking, setAsking] = useState(false);

  if (!asking) {
    return (
      <button type="button" className={className} disabled={disabled} onClick={() => setAsking(true)}>
        {children}
      </button>
    );
  }

  return (
    <span className="confirm" role="group" aria-label={prompt}>
      <span>{prompt}</span>
      <button
        type="button"
        className="btn btn-danger btn-sm"
        disabled={disabled}
        onClick={() => {
          setAsking(false);
          onConfirm();
        }}
      >
        {confirmLabel}
      </button>
      {/* Safe default par focus: galti se Enter dabane par kuch nahi hota */}
      <button type="button" className="btn btn-secondary btn-sm" onClick={() => setAsking(false)} autoFocus>
        No
      </button>
    </span>
  );
}