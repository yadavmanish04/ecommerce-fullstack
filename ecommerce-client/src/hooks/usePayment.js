import { useCallback, useEffect, useRef, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { ApiError, api } from '../lib/api';
import { buildCheckoutOptions, loadRazorpay, openCheckout } from '../lib/razorpay';

// phase: idle -> starting -> open (popup khula hai) -> verifying -> idle
export function usePayment({ onPaid, onUnconfirmed, onError }) {
  const { user } = useAuth();
  const [phase, setPhase] = useState('idle');
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState(null);

  const lock = useRef(false); // double-click par do popup na khulein
  const callbacks = useRef({ onPaid, onUnconfirmed, onError });
  useEffect(() => {
    callbacks.current = { onPaid, onUnconfirmed, onError };
  });

  const pay = useCallback(
    async (orderId) => {
      if (lock.current || !user) return;
      lock.current = true;
      setError(null);
      setNotice(null);
      setPhase('starting');

      try {
        // Server amount tay karta hai (client se nahi). Script ke saath ek hi baar mein
        const [session, Razorpay] = await Promise.all([api.createPayment(orderId), loadRazorpay()]);

        setPhase('open');
        await new Promise((resolve) => {
          let settled = false;
          let lastFailure = null;

          const options = buildCheckoutOptions({
            session,
            user,
            onSuccess: async (response) => {
              if (settled) return;
              settled = true;
              setPhase('verifying');
              try {
                const order = await api.verifyPayment(response);
                callbacks.current.onPaid?.(order);
              } catch (err) {
                if (err instanceof ApiError && err.status >= 400 && err.status < 500) {
                  // Pakka jawab: server ne saaf mana kiya (jaise order pehle hi cancel ho chuka)
                  setError(err);
                  callbacks.current.onError?.(err);
                } else {
                  // Network/5xx: PATA NAHI chala. Paisa kat gaya ho sakta hai, "failed" mat bolo.
                  // Webhook order ko paid kar dega, hum status poll karenge
                  callbacks.current.onUnconfirmed?.(err);
                }
              }
              resolve();
            },
            onDismiss: () => {
              if (settled) return;
              settled = true;
              setNotice(
                lastFailure
                  ? `Payment failed: ${lastFailure}. You can try again.`
                  : 'Payment was not completed. Your order is saved and you can pay before it expires.'
              );
              resolve();
            },
          });

          openCheckout(Razorpay, options, (failure) => {
            lastFailure = failure?.description || 'The payment could not be completed';
          });
        });
      } catch (err) {
        setError(err); // create payment fail, ya script load nahi hui
        callbacks.current.onError?.(err);
      } finally {
        lock.current = false;
        setPhase('idle');
      }
    },
    [user]
  );

  return { pay, phase, error, notice, busy: phase !== 'idle' };
}