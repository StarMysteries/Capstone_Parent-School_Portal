const test = require("node:test");
const assert = require("node:assert/strict");
const { describe } = require("../src/middlewares/activityLog");

test("describe drops ids, /api prefix and query string", () => {
  assert.equal(describe("PUT", "/api/classes/12/grades?x=1"), "Updated classes grades");
  assert.equal(describe("DELETE", "/api/library/materials/5"), "Deleted library materials");
  assert.equal(describe("POST", "/api/12"), "Created record");
});
