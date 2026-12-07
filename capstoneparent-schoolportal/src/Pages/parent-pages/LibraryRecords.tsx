import { AboutChildNavbar } from "@/components/parent/AboutChildNavbar";
import { NavbarParent } from "@/components/parent/NavbarParent";
import { ChevronDown, Search, Loader2 } from "lucide-react";
import { useState, useEffect } from "react";
import { useParentStore } from "@/lib/store/parentStore";
import { parentsApi, type ParentChild, type ChildLibraryRecord } from "@/lib/api/parentsApi";
import { fetchAllPages } from "@/lib/api/libraryApi";
import { formatCopyCode, paginate } from "@/lib/libraryHelpers";
import { Pager } from "@/components/librarian/CopyPager";
import { useFilterPage } from "@/hooks/useFilterPage";
import { useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { schoolKeys, useUserScope } from "@/lib/queryKeys.school";
import { useQueryErrorFeedback } from "@/lib/useQueryErrorFeedback";

const EMPTY_ROWS: ChildLibraryRecord[] = [];

// Server-derived loan_status, so it matches the librarian view (a lost copy is Lost, not Borrowed).
const displayStatus = (rec: { loan_status?: string }) =>
  rec.loan_status === "UNRETURNED" ? "OVERDUE" : (rec.loan_status ?? "BORROWED");

export const LibraryRecords = () => {
  const navigate = useNavigate();
  const { activeChild, children, setActiveChild } = useParentStore();
  const [isDropdownOpen, setIsDropdownOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const scope = useUserScope();

  useEffect(() => {
    if (!activeChild) navigate("/parentview");
  }, [activeChild, navigate]);

  // Every page is fetched so search, status filter and total fines cover all records.
  const recordsQ = useQuery({
    queryKey: schoolKeys.parent.library(scope, { studentId: activeChild?.student_id, limit: 100 }),
    queryFn: () =>
      fetchAllPages((page) =>
        parentsApi.getChildLibraryRecords(activeChild!.student_id, { page, limit: 100 }),
      ),
    enabled: !!activeChild && scope.userId !== null,
  });
  useQueryErrorFeedback(recordsQ.error, "Failed to load library records");
  const records = recordsQ.data ?? EMPTY_ROWS;
  const loading = recordsQ.isFetching;

  const otherChildren = children.filter(
    (child) => child.student_id !== activeChild?.student_id && (child.status === "VERIFIED" || child.status === "ENROLLED")
  );

  const handleSelectChild = (child: ParentChild) => {
    setActiveChild(child);
    setIsDropdownOpen(false);
  };

  const filteredRecords = records.filter((rec) => {
    const matchesSearch = rec.copy?.item?.item_name?.toLowerCase().includes(searchQuery.toLowerCase());
    const status = displayStatus(rec);
    const matchesStatus = statusFilter === "all" || status === statusFilter;
    return matchesSearch && matchesStatus;
  });
  const [page, setPage] = useFilterPage(`${activeChild?.student_id}|${searchQuery}|${statusFilter}`);
  const paged = paginate(filteredRecords, page);
  const hasActiveFilters =
    searchQuery.trim() !== "" || statusFilter !== "all";

  const getStatusColor = (status: string) => {
    switch (status) {
      case "BORROWED": return "bg-green-500 text-white";
      case "RETURNED": return "bg-blue-500 text-white";
      case "OVERDUE": return "bg-red-600 text-white";
      case "LOST": return "bg-red-800 text-white";
      case "GIVEN": return "bg-amber-500 text-white";
      default: return "bg-gray-500 text-white";
    }
  };

  const formatDate = (dateStr: string) => {
    if (!dateStr) return "-";
    return new Date(dateStr).toLocaleDateString();
  };

  if (!activeChild) return null;

  const totalFines = records.reduce((sum, rec) => sum + Number(rec.fine ?? rec.penalty_cost ?? 0), 0);

  return (
    <div className="min-h-screen bg-white">
      <NavbarParent />
      <AboutChildNavbar activeTab="library-records" />

      <main className="mx-auto max-w-7xl px-3 pb-12 pt-4 md:px-6 md:pt-6">
        {/* Student Information */}
        <section className="mb-6 rounded-xl border-2 border-gray-300 bg-white p-4 shadow-sm md:p-6">
          <h2 className="mb-4 text-xl font-bold md:text-2xl">Student Information</h2>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-[2fr_1fr]">
            <div className="space-y-2 break-words">
              <p className="text-base md:text-lg">
                <span className="font-semibold">Student Name:</span> {activeChild.fname} {activeChild.lname}
              </p>
              <p className="text-base md:text-lg">
                <span className="font-semibold">LRN:</span> {activeChild.lrn_number}
              </p>
            </div>
            <div className="space-y-2 break-words">
              <p className="text-base md:text-lg">
                <span className="font-semibold">Grade Level & Section:</span>{" "}
                {activeChild.grade_level?.grade_level} - {activeChild.section?.section_name || "N/A"}
              </p>
              <p className="text-base md:text-lg">
                <span className="font-semibold">School Year:</span> {activeChild.syear_start} - {activeChild.syear_end}
              </p>
            </div>
          </div>
          {otherChildren.length > 0 && (
            <div className="mt-4 flex md:justify-end">
              <div className="relative w-full md:w-auto">
                <button
                  type="button"
                  onClick={() => setIsDropdownOpen(!isDropdownOpen)}
                  className="flex items-center min-h-11 w-full justify-between gap-2 rounded-lg border border-gray-400 bg-white px-4 py-2 text-base md:w-auto md:justify-start md:text-lg font-medium transition-colors hover:bg-gray-50"
                >
                  Switch to another child
                  <ChevronDown className={`h-5 w-5 transition-transform ${isDropdownOpen ? 'rotate-180' : ''}`} />
                </button>
                {isDropdownOpen && (
                  <div className="absolute right-0 mt-2 w-full md:w-80 rounded-lg border border-gray-300 bg-white shadow-lg z-10">
                    {otherChildren.map((child: ParentChild) => (
                      <button
                        key={child.student_id}
                        type="button"
                        onClick={() => handleSelectChild(child)}
                        className="block min-h-11 w-full whitespace-normal break-words px-4 py-3 text-left text-base md:text-lg hover:bg-gray-100 transition-colors first:rounded-t-lg last:rounded-b-lg"
                      >
                        {child.fname} {child.lname}{child.syear_start && child.syear_end ? ` (${child.syear_start}-${child.syear_end})` : ""}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </section>

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1fr_320px]">
          <section className="rounded-xl border-2 border-gray-300 bg-white p-4 shadow-sm md:p-6">
            <h2 className="mb-4 text-xl font-bold md:text-2xl">Library Transactions</h2>

            <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="relative flex-1">
                <Search className="absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-gray-400" />
                <input aria-label="Search book title"
                  type="text"
                  placeholder="Search book title..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="min-h-11 w-full rounded-lg border border-gray-300 py-2 pl-10 pr-4 text-base focus:border-green-600 focus:outline-none"
                />
              </div>
              <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap">
                <select 
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value)}
                  className="min-h-11 w-full rounded-lg border border-gray-300 bg-white px-4 py-2 text-base sm:w-auto focus:border-green-600 focus:outline-none"
                >
                  <option value="all">All Status</option>
                  <option value="BORROWED">Borrowed</option>
                  <option value="OVERDUE">Overdue</option>
                  <option value="RETURNED">Returned</option>
                  <option value="LOST">Lost</option>
                  <option value="GIVEN">Given</option>
                </select>
                {hasActiveFilters ? (
                  <button
                    type="button"
                    onClick={() => {
                      setSearchQuery("");
                      setStatusFilter("all");
                    }}
                    className="min-h-11 w-full rounded-lg bg-red-500 px-4 py-2 font-medium sm:w-auto text-white transition-colors hover:bg-red-600"
                  >
                    Clear Filters
                  </button>
                ) : null}
              </div>
            </div>

            {loading ? (
              <div className="flex justify-center py-12">
                <Loader2 className="h-10 w-10 animate-spin text-green-600" />
              </div>
            ) : (
              <>
                {paged.rows.length === 0 ? (
                  <div className="rounded-lg border border-gray-300 px-2 py-8 text-center text-gray-500 md:hidden">
                    {hasActiveFilters ? "No records match your filters." : "No library records found."}
                  </div>
                ) : (
                  <ul className="space-y-3 md:hidden">
                    {paged.rows.map((rec) => {
                      const status = displayStatus(rec);
                      const fine = Number(rec.fine ?? rec.penalty_cost);
                      return (
                        <li key={rec.mbr_id} className="rounded-lg border border-gray-300 p-3">
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <p className="min-w-0 flex-[1_1_9rem] break-words font-bold">{rec.copy?.item?.item_name}</p>
                            <span className={`inline-block shrink-0 rounded-full px-3 py-1 text-xs font-bold ${getStatusColor(status)}`}>
                              {status}
                            </span>
                          </div>
                          <p className="mt-1 break-words text-xs text-gray-500">
                            Copy: {rec.copy?.copy_code}
                            {rec.copy?.item ? ` (ID: ${formatCopyCode(rec.copy.item.item_type, rec.copy.item_id, rec.copy.copy_code)})` : ""}
                          </p>
                          <dl className="mt-2 grid grid-cols-2 gap-2 text-sm">
                            <div>
                              <dt className="text-xs text-gray-500">Borrowed</dt>
                              <dd>{formatDate(rec.borrowed_at)}</dd>
                            </div>
                            <div>
                              <dt className="text-xs text-gray-500">Due Date</dt>
                              <dd>{formatDate(rec.due_at)}</dd>
                            </div>
                          </dl>
                          {fine > 0 && (
                            <p className="mt-2 flex justify-between border-t border-gray-200 pt-2 text-sm">
                              <span>Fine</span>
                              <span className="font-semibold">{`₱ ${fine.toFixed(2)}`}</span>
                            </p>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                )}
              <div className="hidden overflow-x-auto md:block">
                <table className="w-full min-w-[560px] border-collapse text-left text-sm">
                  <thead>
                    <tr className="bg-gray-100">
                      <th className="border border-gray-400 px-3 py-3 font-semibold">Book Title</th>
                      <th className="border border-gray-400 px-3 py-3 font-semibold">Borrowed</th>
                      <th className="border border-gray-400 px-3 py-3 font-semibold">Due Date</th>
                      <th className="border border-gray-400 px-3 py-3 font-semibold">Status</th>
                      <th className="border border-gray-400 px-3 py-3 text-center font-semibold">Fines</th>
                    </tr>
                  </thead>
                  <tbody>
                    {paged.rows.length === 0 && (
                      <tr>
                        <td colSpan={5} className="border border-gray-400 px-3 py-8 text-center text-gray-500">
                          {hasActiveFilters ? "No records match your filters." : "No library records found."}
                        </td>
                      </tr>
                    )}
                    {paged.rows.map((rec) => {
                      const status = displayStatus(rec);
                      return (
                        <tr key={rec.mbr_id} className="hover:bg-gray-50">
                          <td className="border border-gray-400 px-3 py-3">
                            <p className="font-medium">{rec.copy?.item?.item_name}</p>
                            <p className="text-xs text-gray-500">
                              Copy: {rec.copy?.copy_code}
                              {rec.copy?.item ? ` (ID: ${formatCopyCode(rec.copy.item.item_type, rec.copy.item_id, rec.copy.copy_code)})` : ""}
                            </p>
                          </td>
                          <td className="border border-gray-400 px-3 py-3">{formatDate(rec.borrowed_at)}</td>
                          <td className="border border-gray-400 px-3 py-3">{formatDate(rec.due_at)}</td>
                          <td className="border border-gray-400 px-3 py-3">
                            <span className={`inline-block rounded-full px-3 py-1 text-xs font-bold ${getStatusColor(status)}`}>
                              {status}
                            </span>
                          </td>
                          <td className="border border-gray-400 px-3 py-3 text-center">
                            {Number(rec.fine ?? rec.penalty_cost) > 0 ? `₱ ${Number(rec.fine ?? rec.penalty_cost).toFixed(2)}` : "-"}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              </>
            )}
            <Pager page={paged.page} total={paged.total} onPage={setPage} />
          </section>

          <aside className="order-first lg:order-none rounded-xl border-2 border-gray-300 bg-white p-4 shadow-sm md:p-6 self-start">
            <h2 className="mb-4 text-xl font-bold">Account Summary</h2>
            <div className="space-y-4">
              <div className="flex justify-between border-b pb-2">
                <span className="text-gray-600">Total Borrowed</span>
                <span className="font-bold">{records.length}</span>
              </div>
              <div className="flex justify-between pt-2">
                <span className="text-gray-600">Total Fines</span>
                <span className="font-bold text-red-600">₱ {totalFines.toFixed(2)}</span>
              </div>
            </div>
          </aside>
        </div>
      </main>
    </div>
  );
};
