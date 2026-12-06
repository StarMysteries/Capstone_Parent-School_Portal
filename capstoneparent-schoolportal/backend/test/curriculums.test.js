const test = require("node:test");
const assert = require("node:assert/strict");
const { assertEndReached } = require("../src/utils/curriculumRules");

const now = new Date(2026, 5, 15); // June 2026

test("inactive needs both end month and year", () => {
  assert.throws(() => assertEndReached({ curr_endmonth: null, curr_endyear: 2026 }, now), /before setting/);
  assert.throws(() => assertEndReached({ curr_endmonth: 3, curr_endyear: null }, now), /before setting/);
});

test("inactive needs the end month and year to be reached", () => {
  assert.throws(() => assertEndReached({ curr_endmonth: 7, curr_endyear: 2026 }, now), /reached/);
  assert.doesNotThrow(() => assertEndReached({ curr_endmonth: 6, curr_endyear: 2026 }, now));
  assert.doesNotThrow(() => assertEndReached({ curr_endmonth: 12, curr_endyear: 2025 }, now));
});
