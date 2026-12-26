import { useEffect, useRef } from 'react';

const CLIENT_ID = import.meta.env.VITE_GOOGLE_CLIENT_ID;

export default function GoogleButton({ onCredential }) {
  const ref = useRef(null);
  const handler = useRef(onCredential);
  useEffect(() => { handler.current = onCredential; });

  useEffect(() => {
    if (!CLIENT_ID) return undefined;
    const render = () => {
      if (!ref.current) return;
      window.google.accounts.id.initialize({
        client_id: CLIENT_ID,
        callback: (res) => handler.current(res.credential),
      });
      window.google.accounts.id.renderButton(ref.current, { size: 'large', width: 300, text: 'continue_with' });
    };
    if (window.google?.accounts) { render(); return undefined; }

    let script = document.querySelector('script[data-gsi]');
    if (!script) {
      script = document.createElement('script');
      script.src = 'https://accounts.google.com/gsi/client';
      script.dataset.gsi = 'true';
      document.head.appendChild(script);
    }
    script.addEventListener('load', render);
    return () => script.removeEventListener('load', render);
  }, []);

  return CLIENT_ID ? <div ref={ref} style={{ display: 'flex', justifyContent: 'center', marginTop: '1rem' }} /> : null;
}