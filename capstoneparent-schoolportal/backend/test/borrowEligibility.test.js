const { test } = require("node:test");
const assert = require("node:assert/strict");
const { checkBorrowEligibility: check } = require("../src/services/borrowEligibility");

const now = new Date("2026-06-15T12:00:00+08:00");

test("current year allowed", () => assert.equal(check([2026], now).allowed, true));
test("past year blocked with message", () => {
  const r = check([2025], now);
  assert.equal(r.allowed, false);
  assert.match(r.message, /latest school year \(2025\)/);
});
test("future year blocked", () => assert.equal(check([2027], now).allowed, false));
test("January to May still counts the school year that started last June", () => {
  const jan = new Date("2027-01-15T12:00:00+08:00");
  assert.equal(check([2026], jan).allowed, true);
  assert.equal(check([2027], jan).allowed, true); // pre-enrolled
  assert.equal(check([2025], jan).allowed, false);
  assert.equal(check([2028], jan).allowed, false);
});
test("school year rolls over on June 1 Manila time", () => {
  assert.equal(check([2025], new Date("2026-05-31T23:59:00+08:00")).allowed, true);
  assert.equal(check([2025], new Date("2026-06-01T00:00:00+08:00")).allowed, false);
});
test("no records blocked", () => {
  assert.equal(check([], now).allowed, false);
  assert.equal(check(undefined, now).allowed, false);
});
test("multiple records use latest", () => {
  assert.equal(check([2023, 2026, 2025], now).allowed, true);
  assert.equal(check([2023, 2025], now).allowed, false);
});
test("string years accepted, junk ignored", () => {
  assert.equal(check(["2026", null], now).allowed, true);
});
