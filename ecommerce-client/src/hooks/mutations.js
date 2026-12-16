import { useIsMutating, useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { api } from '../lib/api';

const CART_KEY = ['cart'];

// Stock badla (order bana ya cancel hua): catalogue ka cache purana ho gaya
export function refreshCatalog(queryClient) {
  queryClient.invalidateQueries({ queryKey: ['products'] });
  queryClient.invalidateQueries({ queryKey: ['product'] });
}

export function useCartActions() {
  const queryClient = useQueryClient();
  const [error, setError] = useState(null);

  const shared = {
    mutationKey: CART_KEY,
    onMutate: () => setError(null),
    // Har jawab mein poora naya cart aata hai: seedha cache mein
    onSuccess: (cart) => queryClient.setQueryData(CART_KEY, cart),
    onError: (err) => {
      setError(err);
      // Fail hone ka matlab aksar cart badal chuka hai (stock/price), to sach dobara lo
      queryClient.invalidateQueries({ queryKey: CART_KEY });
    },
  };

  const add = useMutation({
    ...shared,
    mutationFn: ({ productId, quantity }) => api.addToCart(productId, quantity),
  });
  const setQuantity = useMutation({
    ...shared,
    mutationFn: ({ productId, quantity }) => api.setCartQuantity(productId, quantity),
  });
  const remove = useMutation({ ...shared, mutationFn: (productId) => api.removeFromCart(productId) });
  const clear = useMutation({ ...shared, mutationFn: () => api.clearCart() });

  const busy = useIsMutating({ mutationKey: CART_KEY }) > 0;

  return { add, setQuantity, remove, clear, busy, error };
}

export function useCancelOrder(orderId) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: () => api.cancelOrder(orderId),
    onSuccess: (order) => {
      queryClient.setQueryData(['order', orderId], order);
      queryClient.invalidateQueries({ queryKey: ['orders'] });
      refreshCatalog(queryClient); // cancel par stock wapas aaya
    },
  });
}