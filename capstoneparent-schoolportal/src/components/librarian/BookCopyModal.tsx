import React from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import { Modal } from "../ui/modal";
import { Button } from "../ui/button";
import AddBookCopyModal from "./AddBookCopyModal";
import { Pager, CopySearch } from "./CopyPager";
import { MAX_COPIES_PER_TITLE, formatCopyCode, pageCopies } from "@/lib/libraryHelpers";
import { Loader } from "../ui/Loader";
import { libraryApi } from "@/lib/api/libraryApi";
import { invalidateLibrary } from "@/lib/queryKeys.library";
import type { LearningMaterial, MaterialCopy } from "@/lib/api/types";

import { BTN_DANGER, BTN_PRIMARY } from "@/components/librarian/styles";
interface BookCopyModalProps {
  onClose: () => void;
  material: LearningMaterial;
  onMaterialUpdated?: (material: LearningMaterial) => void | Promise<void>;
}

// Copy management only. Borrowing lives on the Borrow Resources page.
const BookCopyModal: React.FC<BookCopyModalProps> = ({
  onClose,
  material,
  onMaterialUpdated,
}) => {
  const queryClient = useQueryClient();
  const [filterStatus, setFilterStatus] = React.useState<string>("Status");
  const [search, setSearch] = React.useState("");
  const [page, setPage] = React.useState(1);
  const [isAddCopyModalOpen, setIsAddCopyModalOpen] = React.useState(false);
  const [copies, setCopies] = React.useState<MaterialCopy[]>(material.copies || []);
  const [loading, setLoading] = React.useState(false);

  React.useEffect(() => {
    setCopies(material.copies || []);
  }, [material]);

  const syncMaterial = async () => {
    setLoading(true);
    try {
      const response = await libraryApi.getMaterialById(material.item_id);
      setCopies(response.data.copies || []);
      await onMaterialUpdated?.(response.data);
    } finally {
      setLoading(false);
    }
  };

  const handleAddCopies = async (quantity: number) => {
    setLoading(true);
    try {
      await libraryApi.addCopies(material.item_id, quantity);
      await invalidateLibrary(queryClient);
      await syncMaterial();
    } finally {
      setLoading(false);
    }
  };

  const { total, rows, page: currentPage } = pageCopies(
    copies.filter((copy) => filterStatus === "Status" || copy.status === filterStatus),
    search,
    page,
    material.item_type,
  );

  return (
    <>
      <Modal
        isOpen={true}
        onClose={onClose}
        isLoading={loading}
        title={`${material.item_type === "Book" ? "Book" : "Resource"} Copies`}
      >
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="rounded-md bg-gray-100 px-4 py-2 text-sm font-semibold text-gray-700">
              Name: {material.item_name}
            </div>
            <div className="rounded-md bg-gray-100 px-4 py-2 text-sm font-semibold text-gray-700">
              Subject: {material.subject?.name ?? material.category?.category_name ?? "N/A"}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <Button
              type="button"
              onClick={() => setIsAddCopyModalOpen(true)}
              disabled={loading}
              className={BTN_PRIMARY}
            >
              <Plus className="h-4 w-4" />
              Add Copy
            </Button>
            <CopySearch
              value={search}
              onChange={(value) => {
                setSearch(value);
                setPage(1);
              }}
            />
            <select
              value={filterStatus}
              onChange={(event) => {
                setFilterStatus(event.target.value);
                setPage(1);
              }}
              className="cursor-pointer rounded-md border border-gray-300 bg-white px-4 py-2 text-sm hover:border-gray-400 focus:outline-none focus:ring-2 focus:ring-(--button-green)"
            >
              <option value="Status">Status</option>
              <option value="AVAILABLE">Available</option>
              <option value="BORROWED">Borrowed</option>
              <option value="LOST">Lost</option>
              <option value="GIVEN">Given</option>
            </select>
            {search.trim() !== "" || filterStatus !== "Status" ? (
              <Button
                type="button"
                className={BTN_DANGER}
                onClick={() => {
                  setSearch("");
                  setFilterStatus("Status");
                  setPage(1);
                }}
              >
                Reset Filters
              </Button>
            ) : null}
          </div>

          <div className="space-y-3">
            {loading ? (
              <Loader />
            ) : (
              <>
                {rows.map((copy) => (
                  <div
                    key={copy.copy_id}
                    className="rounded-md border border-gray-200 p-4 transition-colors hover:bg-gray-50"
                  >
                    <div className="flex items-center justify-between gap-3">
                      <div>
                        <p className="font-semibold text-gray-900">
                          Copy {copy.copy_code}{" "}
                          <span className="rounded bg-gray-100 px-2 py-0.5 text-xs font-medium text-gray-600">
                            ID: {formatCopyCode(material.item_type, copy.item_id, copy.copy_code)}
                          </span>
                        </p>
                        <p className="text-sm text-gray-600">
                          {copy.status === "AVAILABLE"
                            ? `Added: ${new Date(copy.added_at).toLocaleDateString()}`
                            : `Status: ${copy.status}`}
                        </p>
                      </div>
                      <span
                        className={`text-sm font-semibold ${
                          copy.status === "AVAILABLE" ? "text-green-600" : "text-red-500"
                        }`}
                      >
                        {copy.status}
                      </span>
                    </div>
                  </div>
                ))}
                {total === 0 && (
                  <div className="py-4 text-center text-gray-500">
                    {copies.length === 0 ? "No copies yet. Add one!" : "No matching copies."}
                  </div>
                )}
              </>
            )}
          </div>
          <Pager page={currentPage} total={total} onPage={setPage} />
        </div>
      </Modal>

      {isAddCopyModalOpen && (
        <AddBookCopyModal
          onClose={() => setIsAddCopyModalOpen(false)}
          bookTitle={material.item_name}
          itemLabel={material.item_type === "Book" ? "Book" : "Learning Resource"}
          onAddCopies={handleAddCopies}
          remaining={Math.max(0, MAX_COPIES_PER_TITLE - copies.length)}
        />
      )}
    </>
  );
};

export default BookCopyModal;
