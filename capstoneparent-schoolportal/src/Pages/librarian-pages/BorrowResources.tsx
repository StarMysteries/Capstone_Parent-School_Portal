import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Search } from "lucide-react";
import { NavbarLibrarian } from "@/components/librarian/NavbarLibrarian";
import BorrowCopyModal from "@/components/librarian/BorrowCopyModal";
import { Loader } from "@/components/ui/Loader";
import { Button } from "@/components/ui/button";
import { libraryApi } from "@/lib/api/libraryApi";
import { libraryKeys } from "@/lib/queryKeys.library";
import { useQueryErrorFeedback } from "@/lib/useQueryErrorFeedback";
import type { LearningMaterial } from "@/lib/api/types";
import { formatCopyCode, formatGradeLevel, getBadgeColorsForString, paginate } from "@/lib/libraryHelpers";
import { BorrowingTabs } from "@/components/librarian/BorrowingTabs";
import { Pager } from "@/components/librarian/CopyPager";
import { useFilterPage } from "@/hooks/useFilterPage";

import { BTN_DANGER, INPUT_CLS, LIST_ROW } from "@/components/librarian/styles";
const TYPE_OPTIONS = [
  { value: "all", label: "Books & Learning Resources" },
  { value: "Book", label: "Books" },
  { value: "Learning_Resource", label: "Learning Resources" },
];

const EMPTY_MATERIALS: LearningMaterial[] = [];

export const BorrowResources = () => {
  const queryClient = useQueryClient();
  const itemsQuery = useQuery({
    queryKey: libraryKeys.materials(),
    queryFn: () => libraryApi.getEveryMaterial(),
  });
  useQueryErrorFeedback(itemsQuery.error, "Failed to load resources");
  const items = itemsQuery.data ?? EMPTY_MATERIALS;
  const loading = itemsQuery.isLoading;
  const [search, setSearch] = useState("");
  const [type, setType] = useState("all");
  const [selectedId, setSelectedId] = useState<number | null>(null);

  const handleUpdated = (updated: LearningMaterial) => {
    queryClient.setQueryData<LearningMaterial[]>(libraryKeys.materials(), (current) =>
      current?.map((m) => (m.item_id === updated.item_id ? updated : m)),
    );
  };

  // Items with no available copy cannot be borrowed, so they are not listed.
  const borrowable = items.filter(
    (m) =>
      (type === "all" || m.item_type === type) &&
      (m.item_name.toLowerCase().includes(search.toLowerCase()) ||
        (m.copies || []).some((c) =>
          formatCopyCode(m.item_type, m.item_id, c.copy_code).toLowerCase().includes(search.trim().toLowerCase()),
        )) &&
      (m.copies || []).some((c) => c.status === "AVAILABLE"),
  );
  const [page, setPage] = useFilterPage(`${search}|${type}`);
  const paged = paginate(borrowable, page);
  const selected = items.find((m) => m.item_id === selectedId);

  return (
    <div className="min-h-screen">
      <NavbarLibrarian />
      <main className="mx-auto max-w-6xl px-4 py-12">
        <div className="rounded-lg bg-white p-8 shadow-md">
          <BorrowingTabs
            title="Borrow Resources"
            description="Lend an available book or learning resource to a student or staff member."
          />
          <div className="mb-6 flex flex-col gap-4 md:flex-row">
            <div className="relative flex-1">
              <Search className="absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-gray-400" />
              <input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Search book or learning resource..."
                className={`w-full ${INPUT_CLS} py-2 pl-10 pr-4`}
              />
            </div>
            <select
              value={type}
              onChange={(event) => setType(event.target.value)}
              className={`cursor-pointer ${INPUT_CLS} px-4 py-2`}
            >
              {TYPE_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
            {search.trim() !== "" || type !== "all" ? (
              <Button
                type="button"
                className={BTN_DANGER}
                onClick={() => {
                  setSearch("");
                  setType("all");
                }}
              >
                Reset Filters
              </Button>
            ) : null}
          </div>

          <section className="overflow-hidden rounded-lg border border-gray-200 bg-white">
            {loading ? (
              <Loader />
            ) : (
              paged.rows.map((m) => (
                <button
                  type="button"
                  key={m.item_id}
                  onClick={() => setSelectedId(m.item_id)}
                  className={`flex w-full items-center justify-between text-left ${LIST_ROW}`}
                >
                  <span className="text-lg font-medium">{m.item_name}</span>
                  <span className="flex items-center gap-2">
                    <span className="rounded-full bg-green-100 px-2 py-1 text-xs font-semibold text-green-700">
                      {m.copies!.filter((c) => c.status === "AVAILABLE").length} available
                    </span>
                    <span
                      className={`rounded-full px-2 py-1 text-xs font-semibold ${getBadgeColorsForString(formatGradeLevel(m.gl_id))}`}
                    >
                      {formatGradeLevel(m.gl_id)}
                    </span>
                  </span>
                </button>
              ))
            )}
            {!loading && borrowable.length === 0 && (
              <p className="py-8 text-center text-gray-500">Nothing available to borrow.</p>
            )}
          </section>
          <Pager page={paged.page} total={paged.total} onPage={setPage} />
        </div>
      </main>

      {selected && (
        <BorrowCopyModal
          material={selected}
          onMaterialUpdated={handleUpdated}
          onClose={() => setSelectedId(null)}
        />
      )}
    </div>
  );
};
