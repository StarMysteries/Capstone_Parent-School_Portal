const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { MAX_COPIES_PER_TITLE, copyCapError } = require("../src/services/copyLimit");
const { loanStatus, loanStatusWhere } = require("../src/services/libraryLoanStatus");

test("copy cap allows up to 500 and rejects beyond", () => {
  assert.equal(copyCapError(0, 500), null);
  assert.equal(copyCapError(499, 1), null);
  assert.match(copyCapError(500, 1), /^Copy limit reached.*0 more/);
  assert.match(copyCapError(498, 3), /2 more/);
  assert.match(copyCapError(600, 1), /0 more/);
});

test("client copy cap matches the server", () => {
  const source = fs.readFileSync(path.join(__dirname, "../../src/lib/libraryHelpers.ts"), "utf8");
  assert.equal(Number(source.match(/MAX_COPIES_PER_TITLE = (\d+)/)[1]), MAX_COPIES_PER_TITLE);
});

const now = new Date("2026-06-10T12:00:00+08:00");
const record = (due_at, status = "BORROWED", returned_at = null) => ({ due_at, returned_at, copy: { status } });

test("loan status mapping", () => {
  assert.equal(loanStatus(record("2026-06-10T01:00:00+08:00"), now), "BORROWED");
  assert.equal(loanStatus(record("2026-06-09T23:00:00+08:00"), now), "UNRETURNED");
  assert.equal(loanStatus(record("2026-06-01T00:00:00+08:00", "LOST"), now), "LOST");
  assert.equal(loanStatus(record("2026-06-20T00:00:00+08:00", "GIVEN"), now), "GIVEN");
  assert.equal(loanStatus(record("2026-06-01T00:00:00+08:00", "LOST", now), now), "RETURNED");
});

test("loan status filter matches the mapping", () => {
  const today = new Date("2026-06-09T16:00:00Z");
  assert.deepEqual(loanStatusWhere("UNRETURNED", now).record, { returned_at: null, due_at: { lt: today } });
  assert.deepEqual(loanStatusWhere("BORROWED", now).record, { returned_at: null, due_at: { gte: today } });
  assert.deepEqual(loanStatusWhere("LOST", now).copy, { status: "LOST" });
  assert.deepEqual(loanStatusWhere("RETURNED", now).record, { returned_at: { not: null } });
  assert.deepEqual(loanStatusWhere(undefined, now), { record: {} });
});
