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
