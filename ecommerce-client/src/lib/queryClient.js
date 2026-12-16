import { QueryClient } from '@tanstack/react-query';
import { ApiError } from './api';

export function createQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 60_000, // 1 minute tak data "taaza" maana jaye
        gcTime: 5 * 60_000,
        refetchOnWindowFocus: false,
        // 4xx (404, 400...) dobara try karne se theek nahi hote. Network/5xx par 2 baar
        retry: (failureCount, error) => {
          const clientError = error instanceof ApiError && error.status >= 400 && error.status < 500;
          return !clientError && failureCount < 2;
        },
      },
    },
  });
}

export const queryClient = createQueryClient();