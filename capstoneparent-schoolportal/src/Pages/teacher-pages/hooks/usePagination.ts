import { useState } from 'react';

export const PAGE_SIZE = 10;

// resetKey names the current class and filters; changing it returns to page 1.
export const usePagination = <T,>(items: T[], resetKey: string) => {
  const [state, setState] = useState({ resetKey, page: 1 });
  if (state.resetKey !== resetKey) setState({ resetKey, page: 1 });

  const totalPages = Math.max(1, Math.ceil(items.length / PAGE_SIZE));
  const page = state.resetKey === resetKey ? Math.min(state.page, totalPages) : 1;

  return {
    pageItems: items.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE),
    page,
    totalPages,
    total: items.length,
    setPage: (next: number) => setState({ resetKey, page: next }),
  };
};
