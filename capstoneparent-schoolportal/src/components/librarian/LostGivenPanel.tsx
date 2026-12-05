import { useCallback, useEffect, useState } from "react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Loader } from "@/components/ui/Loader";
import { ActionConfirmationModal } from "@/components/general/ActionConfirmationModal";
import { Pager } from "@/components/librarian/CopyPager";
import { PageHeader } from "@/components/librarian/PageHeader";
import { BTN_DANGER, BTN_PRIMARY, BTN_SECONDARY, BTN_SM, INPUT_CLS } from "@/components/librarian/styles";
import { useFilterPage } from "@/hooks/useFilterPage";
import { libraryApi } from "@/lib/api/libraryApi";
import { formatCopyCode } from "@/lib/libraryHelpers";
import type { ItemType, MaterialStatus } from "@/lib/api/types";

type Row = Awaited<ReturnType<typeof libraryApi.listCopies>>["data"][number];

const STATUS_STYLES: Record<MaterialStatus, string> = {
  AVAILABLE: "bg-green-100 text-green-700",
  BORROWED: "bg-blue-100 text-blue-700",
  LOST: "bg-red-100 text-red-700",
  GIVEN: "bg-amber-100 text-amber-700",
};

export const LostGivenPanel = () => {
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [type, setType] = useState<"all" | ItemType>("all");
  const [status, setStatus] = useState<"all" | MaterialStatus>("all");
  const [page, setPage] = useFilterPage(`${query}|${type}|${status}`);
  const [rows, setRows] = useState<Row[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [pending, setPending] = useState<{ copy: Row; status: MaterialStatus } | null>(null);
  const [saving, setSaving] = useState(false);

  // Debounce typing so each keystroke is not a request.
  useEffect(() => {
    const t = setTimeout(() => setQuery(search.trim()), 300);
    return () => clearTimeout(t);
  }, [search]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await libraryApi.listCopies({
        item_type: type === "all" ? undefined : type,
        status: status === "all" ? undefined : status,
        search: query,
        page,
      });
      setRows(res.data);
      setTotal(res.pagination.total);
    } catch (error) {
      console.error("Failed to load copies", error); // apiFetch already showed it
    } finally {
      setLoading(false);
    }
  }, [type, status, query, page]);

  useEffect(() => {
    void load();
  }, [load]);

  const confirm = async () => {
    if (!pending) return;
    setSaving(true);
    try {
      await libraryApi.updateCopyStatus(pending.copy.copy_id, { status: pending.status });
      setPending(null);
      await load();
    } catch (error) {
      console.error("Failed to update copy", error); // apiFetch already showed it
      setPending(null);
    } finally {
      setSaving(false);
    }
  };

  const hasFilters = search !== "" || type !== "all" || status !== "all";
  const label = pending
    ? `${pending.copy.item.item_name} (${formatCopyCode(pending.copy.item.item_type, pending.copy.item_id, pending.copy.copy_code)})`
    : "";
  const messages: Partial<Record<MaterialStatus, string>> = {
    LOST: `Mark ${label} as lost (for example, destroyed by a disaster)? It can no longer be borrowed.`,
    GIVEN: `Mark ${label} as given away (donated)? It can no longer be borrowed.`,
    AVAILABLE: `Restore ${label} to available? It can be borrowed again.`,
  };

  return (
    <div>
      <PageHeader
        title="Manage Lost/Given Items"
        description="Mark book and learning resource copies as lost or given away. These copies cannot be borrowed and are not counted as available."
      />
      <div className="flex flex-col gap-2 sm:flex-row">
        <Input
          placeholder="Search title or ID (e.g. BK-0012-01)..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className={`${INPUT_CLS} px-4 py-2`}
        />
        <select
          value={type}
          onChange={(e) => setType(e.target.value as "all" | ItemType)}
          aria-label="Filter by type"
          className={`cursor-pointer ${INPUT_CLS} px-4 py-2`}
        >
          <option value="all">All Types</option>
          <option value="Book">Books</option>
          <option value="Learning_Resource">Learning Resources</option>
        </select>
        <select
          value={status}
          onChange={(e) => setStatus(e.target.value as "all" | MaterialStatus)}
          aria-label="Filter by status"
          className={`cursor-pointer ${INPUT_CLS} px-4 py-2`}
        >
          <option value="all">All Statuses</option>
          <option value="AVAILABLE">Available</option>
          <option value="BORROWED">Borrowed</option>
          <option value="LOST">Lost</option>
          <option value="GIVEN">Given</option>
        </select>
        {hasFilters ? (
          <Button
            type="button"
            className={BTN_DANGER}
            onClick={() => {
              setSearch("");
              setType("all");
              setStatus("all");
            }}
          >
            Clear Filters
          </Button>
        ) : null}
      </div>

      <div className="mt-4 overflow-hidden rounded-lg border border-gray-200 bg-white">
        {loading ? (
          <Loader />
        ) : (
          rows.map((copy) => (
            <div
              key={copy.copy_id}
              className="flex flex-wrap items-center justify-between gap-3 border-b border-gray-200 px-4 py-3 last:border-b-0 hover:bg-gray-50"
            >
              <div className="min-w-0 flex-1">
                <p className="break-words font-semibold text-gray-900">{copy.item.item_name}</p>
                <p className="text-sm text-gray-600">
                  Copy {copy.copy_code} · ID: {formatCopyCode(copy.item.item_type, copy.item_id, copy.copy_code)} ·{" "}
                  {copy.item.item_type === "Book" ? "Book" : "Learning Resource"}
                </p>
              </div>
              <span className={`rounded-full px-2 py-1 text-xs font-semibold ${STATUS_STYLES[copy.status]}`}>
                {copy.status.charAt(0) + copy.status.slice(1).toLowerCase()}
              </span>
              {copy.status === "AVAILABLE" && (
                <div className="flex gap-2">
                  <button type="button" className={`${BTN_SECONDARY} ${BTN_SM}`} onClick={() => setPending({ copy, status: "LOST" })}>
                    Mark Lost
                  </button>
                  <button type="button" className={`${BTN_SECONDARY} ${BTN_SM}`} onClick={() => setPending({ copy, status: "GIVEN" })}>
                    Mark Given
                  </button>
                </div>
              )}
              {(copy.status === "LOST" || copy.status === "GIVEN") && (
                <button type="button" className={`${BTN_PRIMARY} ${BTN_SM}`} onClick={() => setPending({ copy, status: "AVAILABLE" })}>
                  Restore
                </button>
              )}
              {copy.status === "BORROWED" && <span className="text-sm text-gray-500">Handle in Returns</span>}
            </div>
          ))
        )}
        {!loading && rows.length === 0 && <div className="p-4 text-center text-gray-500">No copies found.</div>}
      </div>
      <Pager page={page} total={total} onPage={setPage} />

      <ActionConfirmationModal
        isOpen={pending !== null}
        onClose={() => setPending(null)}
        onConfirm={() => void confirm()}
        title={pending?.status === "AVAILABLE" ? "Restore Copy" : pending?.status === "LOST" ? "Mark as Lost" : "Mark as Given"}
        message={pending ? (messages[pending.status] ?? "") : ""}
        isLoading={saving}
      />
    </div>
  );
};
