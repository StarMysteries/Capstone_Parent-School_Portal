const test = require("node:test");
const assert = require("node:assert/strict");
const { parseBreaks, breakSchedule, schedulesOverlap, teacherConflictMap } = require("../src/utils/subjectSchedule");

const brk = (kind, time_start, time_end) => ({ kind, time_start, time_end });
const entry = (o = {}) => ({
  srecord_id: 2,
  teacher_id: 9,
  subject_name: "Math",
  class_label: "Grade 4 - A for SY 2026-2027",
  syear_start: 2026,
  syear_end: 2027,
  time_start: "08:00",
  time_end: "08:45",
  days: ["M", "W"],
  ...o,
});
const year = { syear_start: 2026, syear_end: 2027 };
const cand = { time_start: "08:30", time_end: "09:15", days: ["M", "T"] };

test("parseBreaks accepts valid, empty, and rejects bad input", () => {
  assert.deepEqual(parseBreaks([]), []);
  assert.equal(parseBreaks([brk("RECESS", "09:30", "09:45"), brk("LUNCH", "12:00", "12:45")]).length, 2);
  assert.throws(() => parseBreaks("x"), { status: 400 });
  assert.throws(() => parseBreaks([brk("NAP", "09:30", "09:45")]), { status: 400 });
  assert.throws(() => parseBreaks([brk("RECESS", "9:30", "09:45")]), { status: 400 });
  assert.throws(() => parseBreaks([brk("RECESS", "09:45", "09:45")]), { status: 400 });
  assert.throws(() => parseBreaks([brk("RECESS", "09:00", "09:15"), brk("RECESS", "10:00", "10:15")]), { status: 400 });
  assert.throws(() => parseBreaks([brk("RECESS", "09:00", "10:00"), brk("LUNCH", "09:30", "10:30")]), /overlap/);
});

test("break schedule covers Mon-Fri and overlaps subjects only on shared times", () => {
  const b = breakSchedule(brk("LUNCH", "12:00", "12:45"));
  assert.deepEqual(b.days, ["M", "T", "W", "TH", "F"]);
  assert.equal(schedulesOverlap(b, { time_start: "12:30", time_end: "13:00", days: ["F"] }), true);
  assert.equal(schedulesOverlap(b, { time_start: "12:45", time_end: "13:30", days: ["F"] }), false);
  assert.equal(schedulesOverlap(b, { time_start: "12:00", time_end: "13:00", days: ["S"] }), false);
});

test("teacherConflictMap flags same-year overlap with class, subject, time and days", () => {
  const map = teacherConflictMap(cand, year, [entry()], 1);
  assert.deepEqual(map, {
    9: { class_label: "Grade 4 - A for SY 2026-2027", subject_name: "Math", time_start: "08:00", time_end: "08:45", days: ["M", "W"] },
  });
});

test("teacherConflictMap ignores other years, adjacent times, other days and own record", () => {
  assert.deepEqual(teacherConflictMap(cand, year, [entry({ syear_start: 2025, syear_end: 2026 })], 1), {});
  assert.deepEqual(teacherConflictMap(cand, year, [entry({ syear_end: 2028 })], 1), {});
  assert.deepEqual(teacherConflictMap({ ...cand, time_start: "08:45", time_end: "09:30" }, year, [entry()], 1), {});
  assert.deepEqual(teacherConflictMap(cand, year, [entry({ days: ["TH", "F"] })], 1), {});
  assert.deepEqual(teacherConflictMap(cand, year, [entry({ srecord_id: 1 })], 1), {});
  assert.deepEqual(teacherConflictMap(cand, year, [entry({ time_start: null, time_end: null, days: [] })], 1), {});
});

test("teacherConflictMap keeps one clash per teacher", () => {
  const map = teacherConflictMap(cand, year, [entry(), entry({ srecord_id: 3, subject_name: "Science" }), entry({ srecord_id: 4, teacher_id: 10 })], 1);
  assert.deepEqual(Object.keys(map), ["9", "10"]);
  assert.equal(map[9].subject_name, "Math");
});
