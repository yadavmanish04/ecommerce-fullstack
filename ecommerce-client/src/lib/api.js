const API_URL = (
  import.meta.env.VITE_API_URL || "http://localhost:4000"
).replace(/\/+$/, "");
export const API_BASE = `${API_URL}/api/v1`;

const TOKEN_KEY = "shop.token";
let memoryToken = null; // localStorage na chale (private mode) tab bhi is tab mein login rahe

export const tokenStore = {
  get() {
    if (memoryToken) return memoryToken;
    try {
      return localStorage.getItem(TOKEN_KEY);
    } catch {
      return null;
    }
  },
  set(token) {
    memoryToken = token;
    try {
      localStorage.setItem(TOKEN_KEY, token);
    } catch {
      /* storage band hai: memory wala token kaam karega */
    }
  },
  clear() {
    memoryToken = null;
    try {
      localStorage.removeItem(TOKEN_KEY);
    } catch {
      /* ignore */
    }
  },
};

export class ApiError extends Error {
  constructor(message, { status = 0, details, requestId, retryAfter } = {}) {
    super(message);
    this.name = "ApiError";
    this.status = status; // 0 = server tak pahunche hi nahi
    this.details = details;
    this.requestId = requestId;
    this.retryAfter = retryAfter;
  }

  get isNetwork() {
    return this.status === 0;
  }
}

// Token expire/galat ho to AuthContext yahan se logout karwata hai
let unauthorizedHandler = null;
export function setUnauthorizedHandler(fn) {
  unauthorizedHandler = fn;
}

async function request(
  path,
  {
    method = "GET",
    body,
    query,
    signal,
    auth = true,
    headers: extraHeaders,
  } = {},
) {
  const headers = { Accept: "application/json", ...extraHeaders };
  if (body !== undefined) headers["Content-Type"] = "application/json";

  const token = auth ? tokenStore.get() : null;
  if (token) headers.Authorization = `Bearer ${token}`;

  const qs = query ? String(query) : "";
  const url = `${API_BASE}${path}${qs ? `?${qs}` : ""}`;

  let res;
  try {
    res = await fetch(url, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal,
    });
  } catch (err) {
    if (err?.name === "AbortError") throw err; // React Query ne cancel kiya: error nahi
    throw new ApiError(
      "Cannot reach the server. Check your connection and try again.",
      { status: 0 },
    );
  }

  const headerRequestId = res.headers.get("X-Request-Id") ?? undefined;
  if (res.status === 204) return null;

  let text = "";
  try {
    text = await res.text();
  } catch (err) {
    if (err?.name === "AbortError") throw err;
    throw new ApiError("Connection lost while reading the response.", {
      status: 0,
    });
  }

  let data = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = null; // JSON nahi (jaise proxy ka HTML error page)
    }
  }

  if (!res.ok) {
    // Bhejne ke baad token badal gaya ho (naya login) to purani request ke 401 se logout nahi
    if (res.status === 401 && token && tokenStore.get() === token)
      unauthorizedHandler?.();

    throw new ApiError(data?.error || `Request failed (${res.status})`, {
      status: res.status,
      details: data?.details,
      requestId: data?.requestId ?? headerRequestId,
      retryAfter: Number(res.headers.get("Retry-After")) || undefined,
    });
  }

  return data;
}

const enc = encodeURIComponent;

// fetch mein upload progress nahi milta, XMLHttpRequest mein milta hai
function uploadProductImages(productId, files, { onProgress, signal } = {}) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException("Upload cancelled", "AbortError"));
      return;
    }

    const token = tokenStore.get();
    const form = new FormData();
    for (const file of files) form.append("images", file); // field ka naam backend (multer) se match hona chahiye

    const xhr = new XMLHttpRequest();
    xhr.open("POST", `${API_BASE}/products/${enc(productId)}/images`);
    xhr.setRequestHeader("Accept", "application/json");
    if (token) xhr.setRequestHeader("Authorization", `Bearer ${token}`);
    // Content-Type jaan-boojh ke nahi: browser "multipart/form-data; boundary=..." khud lagata hai
    xhr.timeout = 120_000;

    if (xhr.upload) {
      xhr.upload.onprogress = (e) => {
        if (e.lengthComputable)
          onProgress?.(Math.round((e.loaded / e.total) * 100));
      };
    }

    const onAbort = () => xhr.abort();
    signal?.addEventListener("abort", onAbort, { once: true });
    const cleanup = () => signal?.removeEventListener("abort", onAbort);

    xhr.onload = () => {
      cleanup();
      let data = null;
      try {
        data = xhr.responseText ? JSON.parse(xhr.responseText) : null;
      } catch {
        data = null;
      }

      if (xhr.status >= 200 && xhr.status < 300) {
        resolve(data);
      } else {
        if (xhr.status === 401 && token && tokenStore.get() === token)
          unauthorizedHandler?.();
        reject(
          new ApiError(data?.error || `Upload failed (${xhr.status})`, {
            status: xhr.status,
            details: data?.details,
            requestId:
              data?.requestId ??
              xhr.getResponseHeader("X-Request-Id") ??
              undefined,
            retryAfter:
              Number(xhr.getResponseHeader("Retry-After")) || undefined,
          }),
        );
      }
    };
    xhr.onerror = () => {
      cleanup();
      reject(
        new ApiError(
          "Cannot reach the server. Check your connection and try again.",
          { status: 0 },
        ),
      );
    };
    xhr.ontimeout = () => {
      cleanup();
      reject(
        new ApiError("The upload took too long. Try fewer or smaller images.", {
          status: 0,
        }),
      );
    };
    xhr.onabort = () => {
      cleanup();
      reject(new DOMException("Upload cancelled", "AbortError"));
    };

    xhr.send(form);
  });
}

export const api = {
  // Auth
  signup: (body) =>
    request("/auth/signup", { method: "POST", body, auth: false }),
  login: (body) =>
    request("/auth/login", { method: "POST", body, auth: false }),
  forgotPassword: (body) =>
    request("/auth/forgot-password", { method: "POST", body, auth: false }),
  resetPassword: (body) =>
    request("/auth/reset-password", { method: "POST", body, auth: false }),
  googleLogin: (body) =>
    request("/auth/google", { method: "POST", body, auth: false }),
  me: (opts) => request("/auth/me", opts),

  // Catalogue (public: token nahi bhejte, CORS preflight bhi nahi lagta)
  categories: (opts) => request("/categories", { ...opts, auth: false }),
  products: (query, opts) =>
    request("/products", { ...opts, query, auth: false }),
  product: (idOrSlug, opts) =>
    request(`/products/${encodeURIComponent(idOrSlug)}`, {
      ...opts,
      auth: false,
    }),

  // Cart
  cart: (opts) => request("/cart", opts),
  addToCart: (productId, quantity) =>
    request("/cart/items", { method: "POST", body: { productId, quantity } }),
  setCartQuantity: (productId, quantity) =>
    request(`/cart/items/${encodeURIComponent(productId)}`, {
      method: "PATCH",
      body: { quantity },
    }),
  removeFromCart: (productId) =>
    request(`/cart/items/${encodeURIComponent(productId)}`, {
      method: "DELETE",
    }),
  clearCart: () => request("/cart", { method: "DELETE" }),

  // Orders
  createOrder: (shippingAddress, idempotencyKey) =>
    request("/orders", {
      method: "POST",
      body: { shippingAddress },
      headers: { "Idempotency-Key": idempotencyKey },
    }),
  orders: (query, opts) => request("/orders", { ...opts, query }),
  order: (id, opts) => request(`/orders/${encodeURIComponent(id)}`, opts),
  cancelOrder: (id) =>
    request(`/orders/${encodeURIComponent(id)}/cancel`, { method: "POST" }),

  // Payments
  createPayment: (orderId) =>
    request("/payments/create", { method: "POST", body: { orderId } }),
  verifyPayment: (r) =>
    request("/payments/verify", {
      method: "POST",
      body: {
        razorpay_order_id: r.razorpay_order_id,
        razorpay_payment_id: r.razorpay_payment_id,
        razorpay_signature: r.razorpay_signature,
      },
    }),

  // Admin (server har route par role dobara check karta hai)
  admin: {
    products: (query, opts) => request("/admin/products", { ...opts, query }),
    product: (id, opts) => request(`/admin/products/${enc(id)}`, opts),
    createProduct: (body) => request("/products", { method: "POST", body }),
    updateProduct: (id, body) =>
      request(`/products/${enc(id)}`, { method: "PUT", body }),
    deleteProduct: (id) =>
      request(`/products/${enc(id)}`, { method: "DELETE" }), // soft delete = hide
    uploadImages: (id, files, opts) => uploadProductImages(id, files, opts),
    deleteImage: (id, imageId) =>
      request(`/products/${enc(id)}/images/${enc(imageId)}`, {
        method: "DELETE",
      }),

    createCategory: (body) => request("/categories", { method: "POST", body }),
    updateCategory: (id, body) =>
      request(`/categories/${enc(id)}`, { method: "PUT", body }),
    deleteCategory: (id) =>
      request(`/categories/${enc(id)}`, { method: "DELETE" }),

    orders: (query, opts) => request("/admin/orders", { ...opts, query }),
    order: (id, opts) => request(`/admin/orders/${enc(id)}`, opts),
    setOrderStatus: (id, status) =>
      request(`/admin/orders/${enc(id)}/status`, {
        method: "PATCH",
        body: { status },
      }),
    retryRefund: (id) =>
      request(`/admin/orders/${enc(id)}/refund/retry`, { method: "POST" }),

    overview: (query, opts) =>
      request("/admin/stats/overview", { ...opts, query }),
    sales: (query, opts) => request("/admin/stats/sales", { ...opts, query }),
    topProducts: (query, opts) =>
      request("/admin/stats/top-products", { ...opts, query }),
    lowStock: (query, opts) =>
      request("/admin/stats/low-stock", { ...opts, query }),
  },
};
