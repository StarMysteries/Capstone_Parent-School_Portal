/**
 * src/lib/api/libraryApi.ts
 */

import { apiFetch, bearerHeaders } from "./base";
import type {
  ApiData,
  ApiPaginatedData,
  LearningMaterial,
  MaterialCopy,
  BorrowRecord,
  CategoryStatus,
  LibraryCategory,
  LibrarySubject,
  BorrowerLookupResult,
  ItemType,
  LoanStatus,
  MaterialStatus,
} from "./types";

export interface GetMaterialsParams {
  page?: number;
  limit?: number;
  item_type?: ItemType;
  category_id?: number | string;
  grade_level?: number | string;
  subject_id?: number | string;
}

export interface GetBorrowHistoryParams {
  page?: number;
  limit?: number;
  student_id?: number;
  user_id?: number;
  status?: "borrowed" | "returned" | "overdue" | string;
  copy_status?: MaterialStatus;
  loan_status?: "OPEN" | LoanStatus;
  search?: string;
  item_type?: ItemType | "all";
  category_id?: string;
  subject_id?: string;
  grade_level?: string;
}

/** Follows pagination to the end, so client-side filtering never sees a truncated list. */
export async function fetchAllPages<T>(load: (page: number) => Promise<ApiPaginatedData<T>>) {
  const first = await load(1);
  const rows = [...first.data];
  for (let page = 2; page <= first.pagination.totalPages; page++) {
    rows.push(...(await load(page)).data);
  }
  return rows;
}

const CACHE_TTL_MS = 60_000;
const readCache = new Map<string, { at: number; data: Promise<unknown> }>();

/** Cached GET: table pages reopen instantly. Any write below clears the cache. */
function read<T>(path: string, init: Parameters<typeof apiFetch>[1]): Promise<T> {
  const key = `${bearerHeaders().Authorization ?? ""}|${path}`;
  const hit = readCache.get(key);
  if (hit && Date.now() - hit.at < CACHE_TTL_MS) return hit.data as Promise<T>;
  const data = apiFetch<T>(path, init);
  readCache.set(key, { at: Date.now(), data });
  data.catch(() => readCache.delete(key));
  return data;
}

function send<T>(path: string, init: Parameters<typeof apiFetch>[1]): Promise<T> {
  return apiFetch<T>(path, init).finally(() => readCache.clear());
}

export const libraryApi = {
  // Materials
  getAllMaterials: (params?: GetMaterialsParams): Promise<ApiPaginatedData<LearningMaterial>> => {
    const query = new URLSearchParams();
    if (params) {
      Object.entries(params).forEach(([key, value]) => {
        if (value !== undefined && value !== null && value !== "" && value !== "all") {
          query.append(key, String(value));
        }
      });
    }
    return read<ApiPaginatedData<LearningMaterial>>(`/library/materials?${query.toString()}`, {
      headers: bearerHeaders(),
    });
  },

  getEveryMaterial: (item_type?: ItemType) =>
    fetchAllPages((page) => libraryApi.getAllMaterials({ item_type, page, limit: 1000 })),

  getMaterialById: (id: number): Promise<ApiData<LearningMaterial>> =>
    read<ApiData<LearningMaterial>>(`/library/materials/${id}`, {
      headers: bearerHeaders(),
    }),

  createMaterial: (data: Partial<LearningMaterial>) =>
    send<ApiData<LearningMaterial>>("/library/materials", {
      method: "POST",
      headers: { ...bearerHeaders(), "Content-Type": "application/json" },
      body: JSON.stringify(data),
      successMessage: "Material created successfully",
    }),

  updateMaterial: (id: number, data: Partial<LearningMaterial>) =>
    send<ApiData<LearningMaterial>>(`/library/materials/${id}`, {
      method: "PUT",
      headers: { ...bearerHeaders(), "Content-Type": "application/json" },
      body: JSON.stringify(data),
      successMessage: "Material updated successfully",
    }),

  deleteMaterial: (id: number) =>
    send<{ message: string }>(`/library/materials/${id}`, {
      method: "DELETE",
      headers: bearerHeaders(),
      successMessage: "Material deleted successfully",
    }),

  // Copies
  addCopy: (id: number, data: { condition?: string }) =>
    send<ApiData<MaterialCopy>>(`/library/materials/${id}/copies`, {
      method: "POST",
      headers: { ...bearerHeaders(), "Content-Type": "application/json" },
      body: JSON.stringify(data),
      successMessage: "Copy added successfully",
    }),

  addCopies: (id: number, quantity: number) =>
    send<ApiData<{ added: number }>>(`/library/materials/${id}/copies/bulk`, {
      method: "POST",
      headers: { ...bearerHeaders(), "Content-Type": "application/json" },
      body: JSON.stringify({ quantity }),
      successMessage: "Copies added successfully",
    }),

  listCopies: (params: { item_type?: ItemType; status?: MaterialStatus; search?: string; page?: number; limit?: number }) => {
    const query = new URLSearchParams();
    Object.entries(params).forEach(([key, value]) => {
      if (value !== undefined && value !== "") query.append(key, String(value));
    });
    return read<ApiPaginatedData<MaterialCopy & { item: Pick<LearningMaterial, "item_id" | "item_name" | "item_type"> }>>(
      `/library/copies?${query.toString()}`,
      { headers: bearerHeaders() }
    );
  },

  updateCopyStatus: (
    copyId: number,
    data: { status: MaterialStatus; condition?: string }
  ) =>
    send<ApiData<MaterialCopy>>(`/library/copies/${copyId}/status`, {
      method: "PATCH",
      headers: { ...bearerHeaders(), "Content-Type": "application/json" },
      body: JSON.stringify(data),
      successMessage: "Copy status updated successfully",
    }),

  // Borrow & Return
  borrowMaterial: (data: { copy_id: number; student_id?: number; user_id?: number; due_at?: string }) =>
    send<ApiData<BorrowRecord>>("/library/borrow", {
      method: "POST",
      headers: { ...bearerHeaders(), "Content-Type": "application/json" },
      body: JSON.stringify(data),
      successMessage: "Material borrowed successfully",
    }),

  markLoanLost: (borrowId: number, data: { penalty_cost?: number; remarks?: string }) =>
    send<ApiData<BorrowRecord>>(`/library/borrow/${borrowId}/lost`, {
      method: "PATCH",
      headers: { ...bearerHeaders(), "Content-Type": "application/json" },
      body: JSON.stringify(data),
      successMessage: "Marked as lost",
    }),

  returnMaterial: (borrowId: number, data: { remarks?: string }) =>
    send<ApiData<BorrowRecord>>(`/library/borrow/${borrowId}/return`, {
      method: "PATCH",
      headers: { ...bearerHeaders(), "Content-Type": "application/json" },
      body: JSON.stringify(data),
      successMessage: "Material returned successfully",
    }),

  getBorrowHistory: (params?: GetBorrowHistoryParams) => {
    const query = new URLSearchParams();
    if (params) {
      Object.entries(params).forEach(([key, value]) => {
        if (value !== undefined && value !== null && value !== "" && value !== "all") {
          query.append(key, String(value));
        }
      });
    }
    return read<ApiPaginatedData<BorrowRecord>>(
      `/library/borrow/history?${query.toString()}`,
      { headers: bearerHeaders() }
    );
  },

  // Categories
  getAllCategories: () =>
    read<ApiData<LibraryCategory[]>>("/library/categories", {
      headers: bearerHeaders(),
    }),

  getAllSubjects: () =>
    read<ApiData<LibrarySubject[]>>("/library/subjects", {
      headers: bearerHeaders(),
    }),

  lookupBorrowers: (query: string) =>
    read<ApiData<BorrowerLookupResult[]>>(
      `/library/borrowers/lookup?q=${encodeURIComponent(query)}`,
      { headers: bearerHeaders() }
    ),

  createCategory: (data: { category_name: string }) =>
    send<ApiData<LibraryCategory>>("/library/categories", {
      method: "POST",
      headers: { ...bearerHeaders(), "Content-Type": "application/json" },
      body: JSON.stringify(data),
      successMessage: "Category created successfully",
    }),

  updateCategory: (categoryId: number, data: { category_name?: string; status?: CategoryStatus }) =>
    send<ApiData<LibraryCategory>>(`/library/categories/${categoryId}`, {
      method: "PUT",
      headers: { ...bearerHeaders(), "Content-Type": "application/json" },
      body: JSON.stringify(data),
      successMessage: "Category updated successfully",
    }),
};
