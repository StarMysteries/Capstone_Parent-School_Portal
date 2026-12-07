import { NavbarLibrarian } from "@/components/librarian/NavbarLibrarian";
import AddCategoryModal from "@/components/librarian/AddCategoryModal";
import EditCategoryModal from "@/components/librarian/EditCategoryModal";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { LostGivenPanel } from "@/components/librarian/LostGivenPanel";
import { PageHeader } from "@/components/librarian/PageHeader";
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { libraryApi } from "@/lib/api/libraryApi";
import { invalidateLibrary, libraryKeys } from "@/lib/queryKeys.library";
import { REFERENCE_STALE_MS } from "@/lib/queryClient";
import { useQueryErrorFeedback } from "@/lib/useQueryErrorFeedback";
import { Pencil } from "lucide-react";
import { Loader } from "@/components/ui/Loader";
import { ActionConfirmationModal } from "@/components/general/ActionConfirmationModal";
import { Pager } from "@/components/librarian/CopyPager";
import { useFilterPage } from "@/hooks/useFilterPage";
import { paginate } from "@/lib/libraryHelpers";
import type { CategoryStatus, LibraryCategory } from "@/lib/api/types";

import { BTN_DANGER, BTN_PRIMARY, BTN_SECONDARY, BTN_SM, ICON_BTN, INPUT_CLS } from "@/components/librarian/styles";
const TABS = [
  {
    id: "categories",
    label: "Manage Categories",
    description: "Maintain the categories used to organize books and learning resources.",
  },
  {
    id: "lostGiven",
    label: "Manage Lost/Given Items",
    description:
      "Mark found lost copies as available again. Given copies are permanently removed from circulation.",
  },
] as const;

export const ManageCategories = () => {
  const [tab, setTab] = useState<(typeof TABS)[number]["id"]>("categories");
  return (
    <div className="min-h-screen">
      <NavbarLibrarian />
      <main className="max-w-6xl mx-auto py-12 px-4">
        <div className="bg-white rounded-lg shadow-md p-8">
          <PageHeader
            title={TABS.find((t) => t.id === tab)!.label}
            description={TABS.find((t) => t.id === tab)!.description}
          />
          <nav aria-label="Maintenance" className="mb-6 flex flex-wrap gap-2 border-b border-gray-200">
            {TABS.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                aria-current={tab === t.id ? "page" : undefined}
                className={`border-b-2 px-4 py-2 font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-(--button-green) ${
                  tab === t.id
                    ? "border-(--button-green) text-gray-900"
                    : "border-transparent text-gray-500 hover:bg-gray-50 hover:text-gray-900"
                }`}
              >
                {t.label}
              </button>
            ))}
          </nav>
          {tab === "categories" ? <CategoriesPanel /> : <LostGivenPanel />}
        </div>
      </main>
    </div>
  );
};

const EMPTY_CATEGORIES: LibraryCategory[] = [];

const CategoriesPanel = () => {
  const [searchQuery, setSearchQuery] = useState("");
  const [showAddCategoryModal, setShowAddCategoryModal] = useState(false);
  const [editingCategoryId, setEditingCategoryId] = useState<number | null>(null);

  const [statusFilter, setStatusFilter] = useState<"all" | CategoryStatus>("all");
  const [toggling, setToggling] = useState<LibraryCategory | null>(null);
  const [isToggling, setIsToggling] = useState(false);

  const queryClient = useQueryClient();
  const categoriesQuery = useQuery({
    queryKey: libraryKeys.categories(),
    queryFn: () => libraryApi.getAllCategories(),
    staleTime: REFERENCE_STALE_MS,
  });
  useQueryErrorFeedback(categoriesQuery.error, "Failed to load categories");
  const categories = categoriesQuery.data?.data ?? EMPTY_CATEGORIES;
  const loading = categoriesQuery.isFetching;

  const createCategory = async (category_name: string) => {
    await libraryApi.createCategory({ category_name });
    await invalidateLibrary(queryClient);
  };
  const updateCategory = async (
    categoryId: number,
    data: { category_name?: string; status?: CategoryStatus },
  ) => {
    await libraryApi.updateCategory(categoryId, data);
    await invalidateLibrary(queryClient);
  };

  const handleAddCategory = async (newCategory: string) => {
    await createCategory(newCategory);
    setShowAddCategoryModal(false);
  };

  const selectedCategory = categories.find((category) => category.category_id === editingCategoryId) ?? null;

  const handleEditCategory = async (updatedCategoryName: string) => {
    if (!editingCategoryId) return;
    await updateCategory(editingCategoryId, { category_name: updatedCategoryName });
    setEditingCategoryId(null);
  };

  const nextStatus: CategoryStatus = toggling?.status === "ACTIVE" ? "INACTIVE" : "ACTIVE";

  const confirmToggle = async () => {
    if (!toggling) return;
    setIsToggling(true);
    try {
      await updateCategory(toggling.category_id, { status: nextStatus });
    } catch (error) {
      console.error("Failed to update category status", error); // apiFetch already showed it
    } finally {
      setIsToggling(false);
      setToggling(null);
    }
  };

  const filtered = categories.filter(
    (c) =>
      c.category_name.toLowerCase().includes(searchQuery.toLowerCase()) &&
      (statusFilter === "all" || c.status === statusFilter),
  );
  const [page, setPage] = useFilterPage(`${searchQuery}|${statusFilter}`);
  const paged = paginate(filtered, page);
  const hasActiveFilters = searchQuery.trim() !== "" || statusFilter !== "all";

  return (
    <div>
      <div>
          <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-end mb-6">
            <button
              className={`${BTN_PRIMARY} ${BTN_SM}`}
              type="button"
              onClick={() => setShowAddCategoryModal(true)}
            >
              Add Category
            </button>
          </div>

          <div className="mx-auto w-full max-w-2xl">
            <div className="flex flex-col gap-2 sm:flex-row">
              <Input aria-label="Search category"
                placeholder="Search category..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className={`${INPUT_CLS} px-4 py-2 text-center`}
              />
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as "all" | CategoryStatus)}
                aria-label="Filter by status"
                className={`cursor-pointer ${INPUT_CLS} px-4 py-2`}
              >
                <option value="all">All Statuses</option>
                <option value="ACTIVE">Active</option>
                <option value="INACTIVE">Inactive</option>
              </select>
              {hasActiveFilters ? (
                <Button
                  type="button"
                  className={BTN_DANGER}
                  onClick={() => {
                    setSearchQuery("");
                    setStatusFilter("all");
                  }}
                >
                  Clear Filters
                </Button>
              ) : null}
            </div>
            <div className="mt-4 bg-white rounded-lg border border-gray-200 overflow-hidden">
                {loading ? (
                  <Loader />
                ) : (
                  paged.rows.map((c) => (
                    <div
                      key={c.category_id}
                      className="flex items-center justify-between gap-3 border-b border-gray-200 px-4 py-3 transition-colors last:border-b-0 hover:bg-gray-50"
                    >
                      <span className="min-w-0 flex-1 break-words text-left">{c.category_name}</span>
                      <span
                        className={`rounded-full px-2 py-1 text-xs font-semibold ${
                          c.status === "ACTIVE" ? "bg-green-100 text-green-700" : "bg-gray-200 text-gray-700"
                        }`}
                      >
                        {c.status === "ACTIVE" ? "Active" : "Inactive"}
                      </span>
                      <button
                        type="button"
                        onClick={() => setToggling(c)}
                        className={`${c.status === "ACTIVE" ? BTN_SECONDARY : BTN_PRIMARY} ${BTN_SM} w-28`}
                      >
                        {c.status === "ACTIVE" ? "Deactivate" : "Activate"}
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingCategoryId(c.category_id)}
                        aria-label={`Edit ${c.category_name}`}
                        className={ICON_BTN}
                      >
                        <Pencil size={18} />
                      </button>
                    </div>
                  ))
                )}
                {!loading && filtered.length === 0 && (
                  <div className="p-4 text-center text-gray-500">
                    No categories found.
                  </div>
                )}
            </div>
            <Pager page={paged.page} total={paged.total} onPage={setPage} />
          </div>
        </div>

      <ActionConfirmationModal
        isOpen={toggling !== null}
        onClose={() => setToggling(null)}
        onConfirm={() => void confirmToggle()}
        title={nextStatus === "ACTIVE" ? "Activate Category" : "Deactivate Category"}
        message={
          nextStatus === "ACTIVE"
            ? `Make "${toggling?.category_name}" available for materials again?`
            : `Deactivate "${toggling?.category_name}"? Existing materials keep it, but it cannot be assigned to others.`
        }
        isLoading={isToggling}
      />

      {showAddCategoryModal && (
        <AddCategoryModal
          onClose={() => setShowAddCategoryModal(false)}
          onAdd={handleAddCategory}
        />
      )}

      {selectedCategory && (
        <EditCategoryModal
          onClose={() => setEditingCategoryId(null)}
          onEdit={handleEditCategory}
          initialCategoryName={selectedCategory.category_name}
        />
      )}
    </div>
  );
};

