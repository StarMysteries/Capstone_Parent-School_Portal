const { test } = require("node:test");
const assert = require("node:assert/strict");
const { overdueDays, computeFine, startOfManilaDay } = require("../src/services/libraryFine");

const due = "2026-06-10T10:00:00+08:00";

test("not late before or on the due date", () => {
  assert.equal(overdueDays(due, "2026-06-09T23:00:00+08:00"), 0);
  assert.equal(overdueDays(due, "2026-06-10T23:59:59+08:00"), 0);
  assert.equal(computeFine(due, "2026-06-10T23:59:59+08:00"), 0);
});
test("each Manila calendar day late costs 5", () => {
  assert.equal(computeFine(due, "2026-06-11T00:00:00+08:00"), 5);
  assert.equal(overdueDays(due, "2026-06-13T08:00:00+08:00"), 3);
  assert.equal(computeFine(due, "2026-06-13T08:00:00+08:00"), 15);
});
test("compares Manila dates, not UTC dates", () => {
  // Both instants are June 10 in UTC, but the second is June 11 in Manila.
  assert.equal(overdueDays("2026-06-10T01:00:00Z", "2026-06-10T17:00:00Z"), 1);
});
test("start of Manila day", () => {
  assert.equal(startOfManilaDay("2026-06-10T17:00:00Z").toISOString(), "2026-06-10T16:00:00.000Z");
});

const { returnFine } = require("../src/services/libraryFine");
const { loanFields } = require("../src/services/libraryLoanStatus");

test("return rejects a typed fine, empty applies the overdue fine", () => {
  assert.throws(() => returnFine(due, "10", "2026-06-13T08:00:00+08:00"), /must be empty/);
  assert.throws(() => returnFine(due, 0, "2026-06-13T08:00:00+08:00"), /must be empty/);
  assert.equal(returnFine(due, undefined, "2026-06-13T08:00:00+08:00"), 15);
  assert.equal(returnFine(due, "", "2026-06-13T08:00:00+08:00"), 15);
  assert.equal(returnFine(due, null, "2026-06-10T08:00:00+08:00"), 0);
});

test("parent and librarian views share status: lost copy is Lost, not Borrowed", () => {
  const now = new Date("2026-06-11T12:00:00+08:00");
  const open = (status, penalty_cost = 0) => ({ due_at: "2026-06-20T00:00:00+08:00", returned_at: null, penalty_cost, copy: { status } });
  assert.equal(loanFields(open("LOST"), now).loan_status, "LOST");
  assert.equal(loanFields(open("BORROWED"), now).loan_status, "BORROWED");
  assert.equal(loanFields(open("LOST", "50"), now).fine, 50);
  assert.equal(loanFields({ ...open("AVAILABLE"), returned_at: now }, now).fine, undefined);
});
