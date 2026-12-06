const { test } = require("node:test");
const assert = require("node:assert/strict");

const dbPath = require.resolve("../src/config/database");
const calls = [];
// Loan looks open on the initial read, but a concurrent return closes it before the write.
const tx = {
  materialBorrowRecord: { updateMany: async () => ({ count: 0 }), findUnique: async () => ({}) },
  materialCopy: { update: async () => calls.push("copy.update") },
};
const fakeDb = {
  materialBorrowRecord: { findUnique: async () => ({ copy_id: 1, returned_at: null, copy: { status: "BORROWED" } }) },
  $transaction: async (fn) => fn(tx),
};
require.cache[dbPath] = { id: dbPath, filename: dbPath, loaded: true, exports: fakeDb };
const library = require("../src/services/library.service");
const svc = library.libraryService || library;

test("markLoanLost refuses a loan returned concurrently and leaves the copy alone", async () => {
  await assert.rejects(svc.markLoanLost(5, {}), /already been returned/);
  assert.deepEqual(calls, []);
});
