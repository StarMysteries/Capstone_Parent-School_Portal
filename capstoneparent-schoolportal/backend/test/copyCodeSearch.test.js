const { test } = require("node:test");
const assert = require("node:assert/strict");
const { parseCopyCode } = require("../src/services/copyCodeSearch");

test("parses formatted copy IDs", () => {
  assert.deepEqual(parseCopyCode("bk-0012-01"), { item_id: 12, copy_code: 1, item: { item_type: "Book" } });
  assert.deepEqual(parseCopyCode(" LM-0015-02 "), { item_id: 15, copy_code: 2, item: { item_type: "Learning_Resource" } });
});

test("rejects plain text", () => {
  assert.equal(parseCopyCode("Math"), null);
  assert.equal(parseCopyCode("BK-12"), null);
});
