const FINE_PER_DAY_PHP = 5;
const DAY_MS = 24 * 60 * 60 * 1000;
const MANILA_OFFSET_MS = 8 * 60 * 60 * 1000; // Asia/Manila is UTC+8 with no DST.

const manilaDay = (date) => Math.floor((new Date(date).getTime() + MANILA_OFFSET_MS) / DAY_MS);

// Calendar days late in Manila; returning any time on the due date is on time.
const overdueDays = (dueAt, now = new Date()) => Math.max(0, manilaDay(now) - manilaDay(dueAt));

const computeFine = (dueAt, now = new Date()) => overdueDays(dueAt, now) * FINE_PER_DAY_PHP;

const startOfManilaDay = (now = new Date()) => new Date(manilaDay(now) * DAY_MS - MANILA_OFFSET_MS);

const isTyped = (value) => value !== undefined && value !== null && String(value).trim() !== "";

/** Fine charged on return: always the automatic overdue fine; a typed fine is rejected. */
const returnFine = (dueAt, typedFine, now = new Date()) => {
  if (isTyped(typedFine)) {
    throw new Error("Fine to charge must be empty when returning. The overdue fine is applied automatically.");
  }
  return computeFine(dueAt, now);
};

module.exports = { FINE_PER_DAY_PHP, overdueDays, computeFine, startOfManilaDay, returnFine, isTyped };
