const { startOfManilaDay } = require("./libraryFine");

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

module.exports = { LOAN_STATUSES, loanStatus, loanStatusWhere };
