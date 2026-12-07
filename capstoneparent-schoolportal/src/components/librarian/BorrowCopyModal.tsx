import React from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Modal } from "../ui/modal";
import { Button } from "../ui/button";
import BorrowerModal from "./BorrowerModal";
import { Pager, CopySearch } from "./CopyPager";
import { formatCopyCode, pageCopies } from "@/lib/libraryHelpers";
import { Loader } from "../ui/Loader";
import { libraryApi } from "@/lib/api/libraryApi";
import { invalidateLibrary } from "@/lib/queryKeys.library";
import type { LearningMaterial } from "@/lib/api/types";

import { formatDate } from "./loanDisplay";
import { BTN_PRIMARY } from "@/components/librarian/styles";
interface BorrowCopyModalProps {
  onClose: () => void;
  material: LearningMaterial;
  onMaterialUpdated: (material: LearningMaterial) => void | Promise<void>;
}

const BorrowCopyModal: React.FC<BorrowCopyModalProps> = ({
  onClose,
  material,
  onMaterialUpdated,
}) => {
  const queryClient = useQueryClient();
  const [search, setSearch] = React.useState("");
  const [page, setPage] = React.useState(1);
  const [selectedCopyId, setSelectedCopyId] = React.useState<number | null>(null);
  const [loading, setLoading] = React.useState(false);

  // Only copies that can actually be borrowed are ever shown.
  const available = (material.copies || []).filter((copy) => copy.status === "AVAILABLE");
  const { total, rows, page: currentPage } = pageCopies(available, search, page, material.item_type);

  const handleBorrow = async (borrower: { student_id?: number; user_id?: number }) => {
    if (!selectedCopyId) return;
    setLoading(true);
    try {
      await libraryApi.borrowMaterial({
        copy_id: selectedCopyId,
        student_id: borrower.student_id,
        user_id: borrower.user_id,
      });
      setSelectedCopyId(null);
      await invalidateLibrary(queryClient);
      const response = await libraryApi.getMaterialById(material.item_id);
      await onMaterialUpdated(response.data);
    } finally {
      setLoading(false);
    }
  };

  return (
    <>
      <Modal isOpen={true} onClose={onClose} title="Borrow a Copy" isLoading={loading}>
        <div className="space-y-4">
          <div className="rounded-md bg-gray-100 px-4 py-2 text-sm font-semibold text-gray-700">
            {material.item_name}
          </div>
          <CopySearch
            value={search}
            onChange={(value) => {
              setSearch(value);
              setPage(1);
            }}
          />
          {loading ? (
            <Loader />
          ) : (
            <div className="space-y-3">
              {rows.map((copy) => (
                <div
                  key={copy.copy_id}
                  className="flex items-center justify-between gap-3 rounded-md border border-gray-200 p-4 transition-colors hover:bg-gray-50"
                >
                  <p className="font-semibold text-gray-900">
                    Copy {copy.copy_code}{" "}
                    <span className="rounded bg-gray-100 px-2 py-0.5 text-xs font-medium text-gray-600">
                      ID: {formatCopyCode(material.item_type, copy.item_id, copy.copy_code)}
                    </span>
                  </p>
                  <Button
                    type="button"
                    onClick={() => setSelectedCopyId(copy.copy_id)}
                    className={BTN_PRIMARY}
                  >
                    Borrow
                  </Button>
                </div>
              ))}
              {total === 0 && (
                <div className="py-4 text-center text-gray-500">No available copies.</div>
              )}
            </div>
          )}
          <Pager page={currentPage} total={total} onPage={setPage} />
        </div>
      </Modal>

      {selectedCopyId && (
        <BorrowerModal
          onClose={() => setSelectedCopyId(null)}
          onConfirm={handleBorrow}
          lookupBorrowers={async (query) => (await libraryApi.lookupBorrowers(query)).data}
          returnDate={formatDate(new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString())}
          confirmLabel={loading ? "Saving..." : "Confirm"}
        />
      )}
    </>
  );
};

export default BorrowCopyModal;
