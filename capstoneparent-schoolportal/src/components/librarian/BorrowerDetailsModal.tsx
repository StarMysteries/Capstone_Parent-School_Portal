import React from "react";
import { Modal } from "../ui/modal";

type BorrowCopyStatus = "BORROWED" | "AVAILABLE" | "LOST" | "GIVEN";

interface BorrowerDetailsModalProps {
  onClose: () => void;
  itemName?: string;
  status?: BorrowCopyStatus;
  onStatusChange?: (status: BorrowCopyStatus) => void | Promise<void>;
  isSaving?: boolean;
  borrowedDate?: string;
  borrowedTime?: string;
  dueDate?: string;
  dueTime?: string;
  borrowerName?: string;
  gradeLevel?: string;
  section?: string;
}

// Returning is done with "Mark as Returned", not from this dropdown.
const statusOptions: BorrowCopyStatus[] = ["BORROWED", "LOST", "GIVEN"];

const BorrowerDetailsModal: React.FC<BorrowerDetailsModalProps> = ({
  onClose,
  itemName = "Chess Board 2",
  status = "BORROWED",
  onStatusChange,
  isSaving = false,
  borrowedDate = "04/02/25",
  borrowedTime = "10:00 AM",
  dueDate = "04/08/25",
  dueTime = "10:00 AM",
  borrowerName = "Elsa Frost",
  gradeLevel = "Grade 1",
  section = "Pearl",
}) => {
  return (
    <Modal isOpen={true} onClose={onClose} title="Borrower Details">
      <div className="space-y-4">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-[1fr_220px]">
          <div className="rounded-md bg-gray-100 px-4 py-3 text-sm font-semibold text-gray-800">
            ITEM NAME: {itemName}
          </div>
          <select
            value={status}
            onChange={(event) =>
              void onStatusChange?.(event.target.value as BorrowCopyStatus)
            }
            disabled={isSaving}
            className="w-full cursor-pointer px-4 py-3 text-sm font-semibold border-2 border-black rounded-md hover:bg-gray-50 focus:outline-none focus:ring-2 focus:ring-(--button-green) disabled:cursor-not-allowed"
          >
            {statusOptions.map((option) => (
              <option key={option} value={option}>
                {option}
              </option>
            ))}
          </select>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="rounded-md border border-gray-200 p-3">
            <p className="text-sm font-bold text-gray-700">Time Borrowed</p>
            <p className="text-sm text-gray-600">
              {borrowedDate} {borrowedTime}
            </p>
          </div>
          <div className="rounded-md border border-gray-200 p-3">
            <p className="text-sm font-bold text-gray-700">Due</p>
            <p className="text-sm text-gray-600">
              {dueDate} {dueTime}
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_auto] sm:items-center">
          <div className="rounded-md border border-gray-200 p-3 space-y-1 text-sm text-gray-700">
            <p>
              <span className="font-bold">Name:</span> {borrowerName}
            </p>
            <p>
              <span className="font-bold">Grade Level:</span> {gradeLevel}
            </p>
            <p>
              <span className="font-bold">Section:</span> {section}
            </p>
          </div>
          {isSaving && (
            <p className="text-sm font-medium text-gray-500 whitespace-nowrap">
              Saving status...
            </p>
          )}
        </div>
      </div>
    </Modal>
  );
};

export default BorrowerDetailsModal;
