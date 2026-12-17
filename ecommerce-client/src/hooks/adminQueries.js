import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { api } from '../lib/api';
import { toAdminOrderApiParams, toAdminProductApiParams } from '../lib/admin';

const rangeParams = (range, extra = {}) => {
  const p = new URLSearchParams({ from: range.from, to: range.to });
  for (const [key, value] of Object.entries(extra)) p.set(key, String(value));
  return p;
};

export function useAdminProducts(filters) {
  const params = toAdminProductApiParams(filters);
  return useQuery({
    queryKey: ['admin', 'products', params.toString()],
    queryFn: ({ signal }) => api.admin.products(params, { signal }),
    placeholderData: keepPreviousData,
    staleTime: 10_000,
  });
}

// gcTime 0: edit page har baar taaza product se shuru ho (stock orders se badalta rehta hai)
export const useAdminProduct = (id) =>
  useQuery({
    queryKey: ['admin', 'product', id],
    queryFn: ({ signal }) => api.admin.product(id, { signal }),
    enabled: Boolean(id),
    staleTime: 0,
    gcTime: 0,
  });

export function useAdminOrders(filters) {
  const params = toAdminOrderApiParams(filters);
  return useQuery({
    queryKey: ['admin', 'orders', params.toString()],
    queryFn: ({ signal }) => api.admin.orders(params, { signal }),
    placeholderData: keepPreviousData,
    staleTime: 10_000,
  });
}

export const useAdminOrder = (id) =>
  useQuery({
    queryKey: ['admin', 'order', id],
    queryFn: ({ signal }) => api.admin.order(id, { signal }),
    enabled: Boolean(id),
    staleTime: 0,
    // Refund chal raha ho to Razorpay ka webhook status badal dega: khud dekhte raho
    refetchInterval: (query) => (query.state.data?.payment?.status === 'refund_pending' ? 5000 : false),
  });

export const useAdminOverview = (range) =>
  useQuery({
    queryKey: ['admin', 'stats', 'overview', range.from, range.to],
    queryFn: ({ signal }) => api.admin.overview(rangeParams(range), { signal }),
    placeholderData: keepPreviousData,
    staleTime: 30_000,
  });

export const useAdminSales = (range, interval) =>
  useQuery({
    queryKey: ['admin', 'stats', 'sales', range.from, range.to, interval],
    queryFn: ({ signal }) => api.admin.sales(rangeParams(range, { interval }), { signal }),
    placeholderData: keepPreviousData,
    staleTime: 30_000,
  });

export const useAdminTopProducts = (range, by) =>
  useQuery({
    queryKey: ['admin', 'stats', 'top', range.from, range.to, by],
    queryFn: ({ signal }) => api.admin.topProducts(rangeParams(range, { by, limit: 5 }), { signal }),
    placeholderData: keepPreviousData,
    staleTime: 30_000,
  });

export const useAdminLowStock = (threshold) =>
  useQuery({
    queryKey: ['admin', 'stats', 'low-stock', threshold],
    queryFn: ({ signal }) =>
      api.admin.lowStock(new URLSearchParams({ threshold: String(threshold), limit: '10' }), { signal }),
    placeholderData: keepPreviousData,
    staleTime: 0, // admin ko taaza stock chahiye
  });