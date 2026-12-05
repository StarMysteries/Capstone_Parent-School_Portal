const { startOfManilaDay, overdueDays, computeFine } = require("./libraryFine");

const LOAN_STATUSES = ["OPEN", "BORROWED", "UNRETURNED", "RETURNED", "LOST", "GIVEN"];

/** Display status of a borrow record. A closed loan is Returned whatever its copy did later. */
const loanStatus = (record, now = new Date()) => {
  if (record.returned_at) return "RETURNED";
  const copyStatus = record.copy?.status;
  if (copyStatus === "LOST" || copyStatus === "GIVEN") return copyStatus;
  return new Date(record.due_at) < startOfManilaDay(now) ? "UNRETURNED" : "BORROWED";
};

/** Query form of loanStatus, so the filter applies before pagination. */
const loanStatusWhere = (status, now = new Date()) => {
  const open = { returned_at: null };
  const today = startOfManilaDay(now);
  const held = { status: { notIn: ["LOST", "GIVEN"] } };
  switch (status) {
    case "OPEN":
      return { record: open };
    case "BORROWED":
      return { record: { ...open, due_at: { gte: today } }, copy: held };
    case "UNRETURNED":
      return { record: { ...open, due_at: { lt: today } }, copy: held };
    case "RETURNED":
      return { record: { returned_at: { not: null } } };
    case "LOST":
    case "GIVEN":
      return { record: open, copy: { status } };
    default:
      return { record: {} };
  }
};

/** Status and fine fields shared by librarian and parent views; record needs `copy`. */
const loanFields = (record, now = new Date()) => {
  const status = loanStatus(record, now);
  const recorded = Number(record.penalty_cost) || 0;
  return {
    loan_status: status,
    overdue_days: overdueDays(record.due_at, record.returned_at ?? now),
    // A closed loan's fine is the stored penalty_cost; a lost loan keeps the fine recorded at marking.
    ...(record.returned_at
      ? {}
      : { fine: status === "LOST" && recorded > 0 ? recorded : computeFine(record.due_at, now) }),
  };
};

module.exports = { LOAN_STATUSES, loanStatus, loanStatusWhere, loanFields };
