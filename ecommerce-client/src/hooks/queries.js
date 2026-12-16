import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { api } from '../lib/api';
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
    queryKey: ['products', params.toString()], // filters badle to naya key, naya fetch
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