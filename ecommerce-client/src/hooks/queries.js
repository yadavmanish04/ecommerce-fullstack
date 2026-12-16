import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useAuth } from '../context/AuthContext';
import { api } from '../lib/api';
import { toOrderApiParams } from '../lib/orders';
import { PAGE_SIZE, toApiParams } from '../lib/productFilters';

export const useCategories = () =>
  useQuery({
    queryKey: ['categories'],
    queryFn: ({ signal }) => api.categories({ signal }),
    staleTime: 10 * 60_000, // categories kam badalti hain
  });

export function useProducts(filters, limit = PAGE_SIZE) {
  const params = toApiParams(filters, limit);
  return useQuery({
    queryKey: ['products', params.toString()],
    queryFn: ({ signal }) => api.products(params, { signal }),
    placeholderData: keepPreviousData,
  });
}

export const useProduct = (slug) =>
  useQuery({
    queryKey: ['product', slug],
    queryFn: ({ signal }) => api.product(slug, { signal }),
    enabled: Boolean(slug),
  });

// ----- Private data: sirf login ke baad -----

// fresh: checkout jaise page par har baar server se taaza cart (price/stock badal sakta hai)
export function useCart({ fresh = false } = {}) {
  const { status } = useAuth();
  return useQuery({
    queryKey: ['cart'],
    queryFn: ({ signal }) => api.cart({ signal }),
    enabled: status === 'authenticated',
    staleTime: 15_000,
    refetchOnMount: fresh ? 'always' : true,
  });
}

export function useOrders(filters) {
  const { status } = useAuth();
  const params = toOrderApiParams(filters);
  return useQuery({
    queryKey: ['orders', params.toString()],
    queryFn: ({ signal }) => api.orders(params, { signal }),
    enabled: status === 'authenticated',
    placeholderData: keepPreviousData,
  });
}

// pollUntil: is waqt (ms) tak har 3 second status dekho, jab tak order "pending_payment" hai
export function useOrder(id, { pollUntil = 0 } = {}) {
  const { status } = useAuth();
  return useQuery({
    queryKey: ['order', id],
    queryFn: ({ signal }) => api.order(id, { signal }),
    enabled: status === 'authenticated' && Boolean(id),
    staleTime: 0, // order ka status badalta rehta hai
    refetchInterval: (query) =>
      query.state.data?.status === 'pending_payment' && Date.now() < pollUntil ? 3000 : false,
  });
}