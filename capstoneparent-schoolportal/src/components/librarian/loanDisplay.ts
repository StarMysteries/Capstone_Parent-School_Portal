import type { BorrowRecord, LoanStatus } from "@/lib/api/types";

export const LOAN_STATUS_LABELS: Record<LoanStatus, string> = {
  BORROWED: "Borrowed",
  UNRETURNED: "Unreturned",
  RETURNED: "Returned",
  LOST: "Lost",
  GIVEN: "Given",
};

export const LOAN_STATUS_STYLES: Record<LoanStatus, string> = {
  BORROWED: "bg-blue-100 text-blue-700",
  UNRETURNED: "bg-red-100 text-red-700",
  RETURNED: "bg-green-100 text-green-700",
  LOST: "bg-red-600 text-white",
  GIVEN: "bg-amber-100 text-amber-700",
};

export const getBorrowerName = (record: BorrowRecord) => {
  const person = record.student ?? record.user;
  return person ? `${person.fname} ${person.lname}` : "Unknown Borrower";
};

export const formatDate = (value?: string | null) =>
  value ? new Date(value).toLocaleDateString() : "\u2014";
