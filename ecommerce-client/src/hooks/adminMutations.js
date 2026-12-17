import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '../lib/api';

// Admin ne kuch badla: admin ki lists, dashboard aur public catalogue sab purane ho gaye
export function refreshAdminCatalog(queryClient) {
  for (const queryKey of [['admin', 'products'], ['admin', 'stats'], ['products'], ['product']]) {
    queryClient.invalidateQueries({ queryKey });
  }
}

export function useCreateProduct() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload) => api.admin.createProduct(payload),
    onSuccess: (product) => {
      queryClient.setQueryData(['admin', 'product', product.id], product);
      refreshAdminCatalog(queryClient);
    },
  });
}

export function useUpdateProduct(id) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (patch) => api.admin.updateProduct(id, patch),
    onSuccess: (product) => {
      queryClient.setQueryData(['admin', 'product', id], product);
      refreshAdminCatalog(queryClient);
    },
  });
}

// Hide = soft delete, Restore = isActive: true
export function useSetProductActive() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, active }) =>
      active ? api.admin.updateProduct(id, { isActive: true }) : api.admin.deleteProduct(id),
    onSuccess: (_data, { id }) => {
      queryClient.removeQueries({ queryKey: ['admin', 'product', id] });
      refreshAdminCatalog(queryClient);
    },
  });
}

export function useProductImages(productId) {
  const queryClient = useQueryClient();

  const upload = useMutation({
    mutationFn: ({ files, onProgress, signal }) =>
      api.admin.uploadImages(productId, files, { onProgress, signal }),
    onSuccess: (product) => {
      queryClient.setQueryData(['admin', 'product', productId], product);
      refreshAdminCatalog(queryClient);
    },
  });

  const remove = useMutation({
    mutationFn: (imageId) => api.admin.deleteImage(productId, imageId),
    onSuccess: (_data, imageId) => {
      queryClient.setQueryData(['admin', 'product', productId], (old) =>
        old ? { ...old, images: old.images.filter((img) => img.id !== imageId) } : old
      );
      refreshAdminCatalog(queryClient);
    },
  });

  return { upload, remove };
}

export function useCategoryActions() {
  const queryClient = useQueryClient();
  const done = () => {
    queryClient.invalidateQueries({ queryKey: ['categories'] });
    refreshAdminCatalog(queryClient);
  };

  const create = useMutation({ mutationFn: (body) => api.admin.createCategory(body), onSuccess: done });
  const update = useMutation({
    mutationFn: ({ id, patch }) => api.admin.updateCategory(id, patch),
    onSuccess: done,
  });
  const remove = useMutation({ mutationFn: (id) => api.admin.deleteCategory(id), onSuccess: done });

  return { create, update, remove };
}

export function useOrderAdminActions(orderId) {
  const queryClient = useQueryClient();

  // Jawab mein user populate nahi hota: purana populated user rakhte hain, warna customer ka naam gayab ho jata
  const sync = (order) => {
    queryClient.setQueryData(['admin', 'order', orderId], (old) => ({
      ...order,
      user: old && typeof old.user === 'object' ? old.user : order.user,
    }));
    queryClient.invalidateQueries({ queryKey: ['admin', 'orders'] });
    queryClient.invalidateQueries({ queryKey: ['admin', 'stats'] });
    queryClient.invalidateQueries({ queryKey: ['products'] }); // cancel par stock wapas aata hai
    queryClient.invalidateQueries({ queryKey: ['product'] });
  };

  const setStatus = useMutation({ mutationFn: (status) => api.admin.setOrderStatus(orderId, status), onSuccess: sync });
  const retryRefund = useMutation({ mutationFn: () => api.admin.retryRefund(orderId), onSuccess: sync });

  return { setStatus, retryRefund };
}