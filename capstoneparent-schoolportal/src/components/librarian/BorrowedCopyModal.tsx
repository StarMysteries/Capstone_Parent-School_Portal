import React, { useEffect } from "react";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronDown, Search } from "lucide-react";
import { useApiFeedbackStore } from "@/lib/store/apiFeedbackStore";
import { libraryApi } from "@/lib/api/libraryApi";
import { invalidateLibrary, libraryKeys } from "@/lib/queryKeys.library";
import { REFERENCE_STALE_MS } from "@/lib/queryClient";
import { wasFeedbackShown } from "@/lib/api/base";
import type { BorrowRecord, ItemType, LoanStatus } from "@/lib/api/types";
import { GRADE_LEVELS, PAGE_SIZE, formatCopyCode } from "@/lib/libraryHelpers";
import { useFilterPage } from "@/hooks/useFilterPage";
import { Loader } from "../ui/Loader";
import { ActionConfirmationModal } from "../general/ActionConfirmationModal";
import BorrowerDetailsModal from "./BorrowerDetailsModal";
import { Pager } from "./CopyPager";
import { getBorrowerName, formatDate, LOAN_STATUS_LABELS, LOAN_STATUS_STYLES } from "./loanDisplay";
import { BTN_PRIMARY, BTN_SM, INPUT_CLS } from "./styles";

// Given copies are handled under Maintenance > Manage Lost/Given Items.
type StatusFilter = "all" | "OPEN" | Exclude<LoanStatus, "GIVEN">;

const STATUS_FILTER_OPTIONS: Array<{ value: StatusFilter; label: string }> = [
  { value: "OPEN", label: "Current Loans" },
  ...Object.entries(LOAN_STATUS_LABELS)
    .filter(([value]) => value !== "GIVEN")
    .map(([value, label]) => ({ value: value as StatusFilter, label })),
  { value: "all", label: "All Records" },
];

const COLUMNS = [
  "Borrower's Name",
  "LRN",
  "Book Title",
  "Copy ID",
  "Status",
  "Date Borrowed",
  "Return Due Date",
  "Actions",
];

const SELECT_CLS = `w-full cursor-pointer appearance-none ${INPUT_CLS} px-4 py-3`;

const BorrowedCopyModal: React.FC = () => {
  const [searchTerm, setSearchTerm] = React.useState("");
  const [typeFilter, setTypeFilter] = React.useState<"all" | ItemType>("all");
  const [categoryFilter, setCategoryFilter] = React.useState<string>("All");
  const [subjectFilter, setSubjectFilter] = React.useState<string>("All");
  const [gradeFilter, setGradeFilter] = React.useState<string>("All");
  const [statusFilter, setStatusFilter] = React.useState<StatusFilter>("OPEN");
  const [selected, setSelected] = React.useState<BorrowRecord | null>(null);
  const [pendingLost, setPendingLost] = React.useState<{ fine?: number } | null>(null);
  const [pendingReturn, setPendingReturn] = React.useState(false);
  const [isSaving, setIsSaving] = React.useState(false);
  const { showError, clearFeedback } = useApiFeedbackStore();
  const queryClient = useQueryClient();

  const filterKey = [searchTerm, typeFilter, categoryFilter, subjectFilter, gradeFilter, statusFilter].join("|");
  const [page, setPage] = useFilterPage(filterKey);

  // Debounce typing so each keystroke is not a request.
  const [debouncedSearch, setDebouncedSearch] = React.useState("");
  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(searchTerm.trim()), 300);
    return () => clearTimeout(timer);
  }, [searchTerm]);

  const categoriesQuery = useQuery({
    queryKey: libraryKeys.categories(),
    queryFn: () => libraryApi.getAllCategories(),
    staleTime: REFERENCE_STALE_MS,
  });
  const subjectsQuery = useQuery({
    queryKey: libraryKeys.subjects(),
    queryFn: () => libraryApi.getAllSubjects(),
    staleTime: REFERENCE_STALE_MS,
  });
  const categories = categoriesQuery.data?.data ?? [];
  const subjects = subjectsQuery.data?.data ?? [];

  // Filtering and paging happen on the server, so they cover the whole history.
  const orAll = (value: string) => (value === "All" ? undefined : value);
  const historyParams = {
    page,
    limit: PAGE_SIZE,
    search: debouncedSearch,
    item_type: typeFilter,
    category_id: orAll(categoryFilter),
    subject_id: orAll(subjectFilter),
    grade_level: orAll(gradeFilter),
    loan_status: statusFilter === "all" ? undefined : statusFilter,
  };
  const historyQuery = useQuery({
    queryKey: libraryKeys.borrowHistory(historyParams),
    queryFn: () => libraryApi.getBorrowHistory(historyParams),
    placeholderData: keepPreviousData,
  });
  const records: BorrowRecord[] = historyQuery.data?.data ?? [];
  const total = historyQuery.data?.pagination.total ?? 0;
  const loading = historyQuery.isFetching;

  // The last row of the last page can leave the filter after an update.
  const emptyPastFirst = !!historyQuery.data && !historyQuery.isPlaceholderData && records.length === 0 && page > 1;
  const lastPage = historyQuery.data?.pagination.totalPages ?? 1;
  useEffect(() => {
    if (emptyPastFirst) setPage(Math.max(1, lastPage));
    // setPage is recreated each render; the guard values cover the trigger.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [emptyPastFirst, lastPage]);

  useEffect(() => {
    if (historyQuery.error) {
      showError(
        historyQuery.error instanceof Error ? historyQuery.error.message : "Failed to load borrow records.",
      );
    }
  }, [historyQuery.error, showError]);

  const saveChange = async (save: () => Promise<unknown>): Promise<boolean> => {
    clearFeedback();
    setIsSaving(true);
    try {
      await save();
      setSelected(null);
      await invalidateLibrary(queryClient);
      return true;
    } catch (error) {
      console.error("Failed to update borrow record", error);
      if (!wasFeedbackShown(error)) {
        showError(error instanceof Error ? error.message : "Failed to update borrow record.");
      }
      return false;
    } finally {
      setIsSaving(false);
    }
  };

  const confirmReturn = async () => {
    if (!selected) return;
    const ok = await saveChange(() =>
      libraryApi.returnMaterial(selected.mbr_id, { remarks: "Returned via Librarian Dashboard" }),
    );
    if (ok) setPendingReturn(false);
  };

  const confirmMarkLost = async () => {
    if (!selected || !pendingLost) return;
    await saveChange(() => libraryApi.markLoanLost(selected.mbr_id, { penalty_cost: pendingLost.fine }));
    setPendingLost(null);
  };

  const hasActiveFilters =
    searchTerm.trim() !== "" ||
    typeFilter !== "all" ||
    categoryFilter !== "All" ||
    subjectFilter !== "All" ||
    gradeFilter !== "All" ||
    statusFilter !== "OPEN";

  const chevron = (
    <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-500" />
  );

  return (
    <>
      <div className="flex flex-col gap-4">
        <div className="relative">
          <Search className="absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-gray-400" />
          <input
            type="text"
            value={searchTerm}
            maxLength={100}
            onChange={(event) => setSearchTerm(event.target.value)}
            placeholder="Search title, borrower or LRN"
            className={`w-full ${INPUT_CLS} py-3 pl-10 pr-4`}
          />
        </div>

        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <div className="grid flex-1 grid-cols-1 gap-3 sm:grid-cols-3 lg:grid-cols-5">
            <div className="relative">
              <select
                value={typeFilter}
                onChange={(event) => setTypeFilter(event.target.value as "all" | ItemType)}
                aria-label="Filter by type"
                className={SELECT_CLS}
              >
                <option value="all">All Types</option>
                <option value="Book">Books</option>
                <option value="Learning_Resource">Learning Resources</option>
              </select>
              {chevron}
            </div>

            <div className="relative">
              <select
                value={categoryFilter}
                onChange={(event) => setCategoryFilter(event.target.value)}
                className={SELECT_CLS}
              >
                <option value="All">All Categories</option>
                {categories.map((category) => (
                  <option
                    key={category.category_id}
                    value={category.category_id.toString()}
                  >
                    {category.category_name}
                  </option>
                ))}
              </select>
              {chevron}
            </div>

            <div className="relative">
              <select
                value={subjectFilter}
                onChange={(event) => setSubjectFilter(event.target.value)}
                className={SELECT_CLS}
              >
                <option value="All">All Subjects</option>
                {subjects.map((subject) => (
                  <option
                    key={subject.subject_id}
                    value={subject.subject_id.toString()}
                  >
                    {subject.name}
                  </option>
                ))}
              </select>
              {chevron}
            </div>

            <div className="relative">
              <select
                value={gradeFilter}
                onChange={(event) => setGradeFilter(event.target.value)}
                className={SELECT_CLS}
              >
                <option value="All">All Grade Levels</option>
                {GRADE_LEVELS.map((grade) => (
                  <option key={grade.id} value={grade.id.toString()}>
                    {grade.label}
                  </option>
                ))}
              </select>
              {chevron}
            </div>

            <div className="relative">
              <select
                value={statusFilter}
                onChange={(event) => setStatusFilter(event.target.value as StatusFilter)}
                aria-label="Filter by status"
                className={SELECT_CLS}
              >
                {STATUS_FILTER_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
              {chevron}
            </div>
          </div>

          {hasActiveFilters ? (
            <button
              type="button"
              onClick={() => {
                setSearchTerm("");
                setTypeFilter("all");
                setCategoryFilter("All");
                setSubjectFilter("All");
                setGradeFilter("All");
                setStatusFilter("OPEN");
              }}
              className="cursor-pointer rounded-md bg-red-600 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-red-700 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500 focus-visible:ring-offset-2 sm:shrink-0"
            >
              Clear Filter
            </button>
          ) : null}
        </div>

        {loading ? (
          <Loader />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[900px] border-collapse text-left text-sm">
              <thead>
                <tr className="bg-gray-100">
                  {COLUMNS.map((column) => (
                    <th key={column} scope="col" className="border border-gray-300 px-3 py-3 font-semibold">
                      {column}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {records.map((record) => {
                  const status = record.loan_status ?? "BORROWED";
                  const daysLate = record.overdue_days ?? 0;
                  const cell = "border border-gray-300 px-3 py-3";
                  return (
                    <tr key={record.mbr_id} className="transition-colors hover:bg-green-100">
                      <td className={`${cell} font-medium`}>{getBorrowerName(record)}</td>
                      <td className={cell}>{record.student?.lrn_number || "\u2014"}</td>
                      <td className={cell}>{record.copy?.item?.item_name}</td>
                      <td className={cell}>
                        {record.copy?.item ? (
                          <>
                            <p>Copy {record.copy.copy_code}</p>
                            <p className="text-xs text-gray-500">
                              ID: {formatCopyCode(record.copy.item.item_type, record.copy.item_id, record.copy.copy_code)}
                            </p>
                          </>
                        ) : (
                          record.copy?.copy_code
                        )}
                      </td>
                      <td className={cell}>
                        <span className={`inline-block rounded-full px-3 py-1 text-xs font-bold ${LOAN_STATUS_STYLES[status]}`}>
                          {LOAN_STATUS_LABELS[status]}
                        </span>
                        {!record.returned_at && daysLate > 0 && (
                          <p className="mt-1 text-xs font-semibold text-red-600">
                            {daysLate} day(s) late
                          </p>
                        )}
                      </td>
                      <td className={cell}>{formatDate(record.borrowed_at)}</td>
                      <td className={cell}>{formatDate(record.due_at)}</td>
                      <td className={cell}>
                        <button
                          type="button"
                          onClick={() => setSelected(record)}
                          aria-label={`Update ${record.copy?.item?.item_name} borrowed by ${getBorrowerName(record)}`}
                          className={`${BTN_PRIMARY} ${BTN_SM}`}
                        >
                          Update
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {records.length === 0 && (
              <p className="py-8 text-center text-gray-500">No borrow records found.</p>
            )}
          </div>
        )}
        <Pager page={page} total={total} onPage={setPage} />
      </div>

      {selected && (
        <BorrowerDetailsModal
          record={selected}
          isSaving={isSaving}
          onClose={() => setSelected(null)}
          onReturn={() => setPendingReturn(true)}
          onMarkLost={(fine) => setPendingLost({ fine })}
        />
      )}

      <ActionConfirmationModal
        isOpen={pendingReturn}
        onClose={() => setPendingReturn(false)}
        onConfirm={() => void confirmReturn()}
        title="Return Item"
        message={`Return "${selected?.copy?.item?.item_name}"${selected?.copy?.item ? ` (${formatCopyCode(selected.copy.item.item_type, selected.copy.item_id, selected.copy.copy_code)})` : ""} borrowed by ${selected ? getBorrowerName(selected) : "the borrower"}?`}
        confirmLabel={isSaving ? "Returning..." : "Return"}
        isLoading={isSaving}
      />

      <ActionConfirmationModal
        isOpen={pendingLost !== null}
        onClose={() => setPendingLost(null)}
        onConfirm={() => void confirmMarkLost()}
        title="Mark as Lost"
        message={`Mark "${selected?.copy?.item?.item_name}"${selected?.copy?.item ? ` (${formatCopyCode(selected.copy.item.item_type, selected.copy.item_id, selected.copy.copy_code)})` : ""} as lost${pendingLost?.fine !== undefined ? ` with a fine of \u20b1${pendingLost.fine.toFixed(2)}` : ""}?`}
        confirmVariant="destructive"
        isLoading={isSaving}
      />
    </>
  );
};

export default BorrowedCopyModal;
