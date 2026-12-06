import type { QueryClient } from "@tanstack/react-query";
import type { GetBorrowHistoryParams } from "@/lib/api/libraryApi";
import type { ItemType, MaterialStatus } from "@/lib/api/types";

export interface CopyListParams {
  item_type?: ItemType;
  status?: MaterialStatus;
  search?: string;
  page?: number;
  limit?: number;
}

export const libraryKeys = {
  /** Every material (all pages) of one type, or all types when omitted. */
  materials: (item_type?: ItemType) => ["materials", "librarian", { item_type }] as const,
  copies: (params: CopyListParams) => ["copies", "librarian", params] as const,
  borrowHistory: (params: GetBorrowHistoryParams) => ["borrow-history", "librarian", params] as const,
  categories: () => ["categories", "librarian"] as const,
  subjects: () => ["subjects", "library"] as const,
  borrowers: (query: string) => ["borrowers", "librarian", query] as const,
};

/** Library writes (borrow, return, copy/material/category changes) touch each other: over-invalidate. */
export const invalidateLibrary = (qc: QueryClient) =>
  Promise.all(
    ["materials", "copies", "borrow-history", "categories"].map((root) =>
      qc.invalidateQueries({ queryKey: [root] }),
    ),
  );
