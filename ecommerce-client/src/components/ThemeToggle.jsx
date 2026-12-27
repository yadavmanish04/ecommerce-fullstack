import { useEffect, useState } from 'react';

function initialTheme() {
  try {
    const saved = localStorage.getItem('shop.theme');
    if (saved) return saved;
  } catch { /* storage unavailable */ }
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

document.documentElement.dataset.theme = initialTheme(); // before first render

export default function ThemeToggle() {
  const [theme, setTheme] = useState(initialTheme);
  const next = theme === 'dark' ? 'light' : 'dark';

  useEffect(() => { document.documentElement.dataset.theme = theme; }, [theme]);

  function toggle() {
    setTheme(next);
    try { localStorage.setItem('shop.theme', next); } catch { /* ignore */ }
  }

  return (
    <button type="button" className="btn btn-secondary btn-sm" onClick={toggle} aria-label={`Switch to ${next} theme`}>
      {theme === 'dark' ? '☀️' : '🌙'}
    </button>
  );
}
