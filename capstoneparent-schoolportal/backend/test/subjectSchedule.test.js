const test = require("node:test");
const assert = require("node:assert/strict");
const {
  parseSchedule,
  schedulesOverlap,
  toDbTime,
  fromDbTime,
  withSchedule,
} = require("../src/utils/subjectSchedule");

const sched = (time_start, time_end, days) => ({ time_start, time_end, days });

test("parseSchedule normalises days and requires every field", () => {
  assert.deepEqual(parseSchedule(sched("08:00", "08:45", ["W", "M", "M"])), sched("08:00", "08:45", ["M", "W"]));
  assert.throws(() => parseSchedule(sched("", "08:45", ["M"])), /required/);
  assert.throws(() => parseSchedule(sched("08:00", "25:00", ["M"])), /required/);
  assert.throws(() => parseSchedule(sched("08:00", "08:45", [])), /at least one day/);
  assert.throws(() => parseSchedule(sched("08:00", "08:45", ["SU"])), /Days must be/);
  assert.throws(() => parseSchedule(sched("08:00", "08:45", "M")), /at least one day/);
});

test("parseSchedule rejects an end time that is not after the start", () => {
  assert.throws(() => parseSchedule(sched("09:00", "09:00", ["M"])), /later than start/);
  assert.throws(() => parseSchedule(sched("09:00", "08:00", ["M"])), /later than start/);
});

test("schedulesOverlap needs a shared day and overlapping times", () => {
  const mw = sched("08:00", "09:00", ["M", "W"]);
  assert.equal(schedulesOverlap(mw, sched("08:30", "09:30", ["W", "F"])), true);
  assert.equal(schedulesOverlap(mw, sched("08:30", "09:30", ["T", "TH"])), false);
  assert.equal(schedulesOverlap(mw, sched("09:00", "10:00", ["M"])), false);
});

test("db times round-trip as UTC wall-clock HH:MM", () => {
  assert.equal(fromDbTime(toDbTime("12:45")), "12:45");
  assert.equal(fromDbTime(null), null);
});

test("withSchedule exposes HH:MM times and ordered day codes", () => {
  const out = withSchedule({
    srecord_id: 1,
    time_start: toDbTime("08:00"),
    time_end: toDbTime("08:45"),
    days: [{ days_of_week: "TH" }, { days_of_week: "T" }],
  });
  assert.deepEqual([out.time_start, out.time_end, out.days], ["08:00", "08:45", ["T", "TH"]]);
  assert.deepEqual(withSchedule({ time_start: null, time_end: null, days: [] }).days, []);
});
