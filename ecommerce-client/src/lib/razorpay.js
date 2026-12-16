const SCRIPT_SRC = 'https://checkout.razorpay.com/v1/checkout.js';
let loading = null;

// Razorpay ki script sirf tab load hoti hai jab pay karna ho (page ko bhaari nahi banati)
export function loadRazorpay() {
  if (typeof window !== 'undefined' && window.Razorpay) return Promise.resolve(window.Razorpay);
  if (loading) return loading; // do jagah se ek saath call ho to ek hi script

  loading = new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = SCRIPT_SRC;
    script.async = true;

    const fail = () => {
      loading = null; // agli baar dobara koshish ho sake
      script.remove();
      reject(
        new Error(
          'Could not load the payment window. Check your internet connection or disable your ad blocker, then try again.'
        )
      );
    };

    script.onload = () => (window.Razorpay ? resolve(window.Razorpay) : fail());
    script.onerror = fail;
    document.head.appendChild(script);
  });

  return loading;
}

export function buildCheckoutOptions({ session, user, onSuccess, onDismiss }) {
  return {
    key: session.keyId,
    amount: session.amount,        // server ne diya, paise mein
    currency: session.currency,
    order_id: session.razorpayOrderId,
    name: 'Shop',
    description: `Order #${String(session.orderId).slice(-8).toUpperCase()}`,
    prefill: { name: user?.name ?? '', email: user?.email ?? '' },
    theme: { color: '#4f46e5' },
    handler: onSuccess,
    // confirm_close: galti se popup band hone par pooch leta hai
    modal: { ondismiss: onDismiss, confirm_close: true },
  };
}

export function openCheckout(Razorpay, options, onFailed) {
  const instance = new Razorpay(options);
  // Ek attempt fail hone par user popup mein dobara try kar sakta hai, isliye popup band nahi karte
  instance.on('payment.failed', (response) => onFailed?.(response?.error));
  instance.open();
  return instance;
}