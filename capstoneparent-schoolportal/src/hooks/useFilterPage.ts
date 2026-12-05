import { useState } from "react";

/** Page number that goes back to 1 whenever `filterKey` changes. */
export const useFilterPage = (filterKey: string) => {
  const [state, setState] = useState({ key: filterKey, page: 1 });
  const page = state.key === filterKey ? state.page : 1;
  const setPage = (next: number) => setState({ key: filterKey, page: next });
  return [page, setPage] as const;
};
