import { QueryClient } from "@tanstack/react-query";

/** Long staleTime for low-churn reference data (categories, subjects, grade levels, announcements). */
export const REFERENCE_STALE_MS = 5 * 60_000;

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: { staleTime: 30_000, refetchOnWindowFocus: false, retry: 1 },
  },
});
