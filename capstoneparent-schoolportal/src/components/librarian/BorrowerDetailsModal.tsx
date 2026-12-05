import React from "react";
import { Modal } from "../ui/modal";
import { Button } from "../ui/button";
import type { BorrowRecord, MaterialStatus } from "@/lib/api/types";
import { formatCopyCode, formatGradeLevel } from "@/lib/libraryHelpers";
import { useApiFeedbackStore } from "@/lib/store/apiFeedbackStore";
import { formatDate, getBorrowerName, LOAN_STATUS_LABELS } from "./loanDisplay";
import { BTN_MODAL, BTN_PRIMARY, BTN_SECONDARY, INPUT_CLS } from "./styles";

interface BorrowerDetailsModalProps {
  record: BorrowRecord;
  isSaving: boolean;
  onClose: () => void;
  onReturn: (fine: number) => void;
  onStatusChange: (status: MaterialStatus) => void;
}

// Returning is done with "Return Book", not from this dropdown.
const STATUS_OPTIONS: MaterialStatus[] = ["BORROWED", "LOST", "GIVEN"];

const BorrowerDetailsModal: React.FC<BorrowerDetailsModalProps> = ({
  record,
  isSaving,
  onClose,
  onReturn,
  onStatusChange,
}) => {
  const [fineInput, setFineInput] = React.useState(String(record.fine ?? 0));
  const showError = useApiFeedbackStore((state) => state.showError);
  const isOpenLoan = !record.returned_at;
  const { student } = record;

  const details: Array<[string, React.ReactNode]> = [
    ["Borrower", getBorrowerName(record)],
    ["LRN", student?.lrn_number || "\u2014"],
    ...(student ? [["Grade Level", formatGradeLevel(student.gl_id)] as [string, string]] : []),
    ...(student?.section ? [["Section", student.section] as [string, string]] : []),
    ["Title", record.copy?.item?.item_name],
    ["Copy ID", record.copy?.item ? formatCopyCode(record.copy.item.item_type, record.copy.item_id, record.copy.copy_code) : record.copy?.copy_code],
    ["Status", LOAN_STATUS_LABELS[record.loan_status ?? "BORROWED"]],
    ["Borrowed", formatDate(record.borrowed_at)],
    ["Due", formatDate(record.due_at)],
    ["Returned", formatDate(record.returned_at)],
    ["Days late", record.overdue_days ?? 0],
    ["Fine", `\u20b1${Number((isOpenLoan ? record.fine : record.penalty_cost) ?? 0).toFixed(2)}`],
  ];

  const handleReturn = () => {
    const fine = Number(fineInput);
    if (fineInput.trim() === "" || !Number.isFinite(fine) || fine < 0) {
      showError("Fine must be zero or more.");
      return;
    }
    onReturn(fine);
  };

  return (
    <Modal isOpen={true} onClose={isSaving ? () => {} : onClose} title="Borrow Details">
      <div className="space-y-4 text-sm text-gray-900">
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
          {details.map(([label, value]) => (
            <React.Fragment key={label}>
              <dt className="font-bold">{label}</dt>
              <dd>{value}</dd>
            </React.Fragment>
          ))}
        </dl>

        {isOpenLoan && (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="block font-bold">
              Fine to charge (₱)
              <input
                type="number"
                min="0"
                step="0.01"
                value={fineInput}
                onChange={(event) => setFineInput(event.target.value)}
                disabled={isSaving}
                className={`mt-1 block w-full ${INPUT_CLS} px-4 py-2 font-normal`}
              />
            </label>
            <label className="block font-bold">
              Copy status
              <select
                value={record.copy?.status ?? "BORROWED"}
                onChange={(event) => onStatusChange(event.target.value as MaterialStatus)}
                disabled={isSaving}
                className={`mt-1 block w-full cursor-pointer ${INPUT_CLS} px-4 py-2 font-normal`}
              >
                {STATUS_OPTIONS.map((option) => (
                  <option key={option} value={option}>
                    {LOAN_STATUS_LABELS[option as "BORROWED" | "LOST" | "GIVEN"]}
                  </option>
                ))}
              </select>
            </label>
          </div>
        )}

        <div className="flex justify-end gap-3">
          <Button type="button" onClick={onClose} disabled={isSaving} className={`${BTN_SECONDARY} ${BTN_MODAL}`}>
            Cancel
          </Button>
          {isOpenLoan && (
            <Button type="button" onClick={handleReturn} disabled={isSaving} className={`${BTN_PRIMARY} ${BTN_MODAL}`}>
              {isSaving ? "Saving..." : "Return Book"}
            </Button>
          )}
        </div>
      </div>
    </Modal>
  );
};

export default BorrowerDetailsModal;
