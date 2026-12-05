const { test } = require("node:test");
const assert = require("node:assert/strict");
const { toTitleCaseName } = require("../src/utils/titleCase");
const { parseSchoolYear, resolveStudentColumns, toCsv, readImportWorkbook, readSheetRows } = require("../src/utils/importValidation");
const { quarterGeneralAverages } = require("../src/utils/gradeConfig");

test("names are saved in Title Case", () => {
  for (const [input, expected] of [
    ["  jUAN   dela  CRUZ ", "Juan Dela Cruz"],
    ["ANNE-MARIE", "Anne-Marie"],
    ["o'brien", "O'Brien"],
    ["PEÑA", "Peña"],
    ["peña", "Peña"],
    ["ñino", "Ñino"],
    ["santos iii", "Santos III"],
    ["reyes IV", "Reyes IV"],
    ["cruz ii", "Cruz II"],
    ["ma.luisa", "Ma.Luisa"],
    ["McDonald", "McDonald"],
  ]) {
    assert.equal(toTitleCaseName(input), expected);
  }
  assert.equal(toTitleCaseName(undefined), undefined);
});

test("school year accepts en dash and hyphen", () => {
  for (const text of ["2025–2026", "2025-2026", " 2025 — 2026 "]) {
    assert.deepEqual(parseSchoolYear(text), { syear_start: "2025", syear_end: "2026" });
  }
  assert.deepEqual(parseSchoolYear("2025/26"), { syear_start: "2025/26", syear_end: "" });
});

test("exported and two-year layouts both read, including through CSV", () => {
  const rows = [["LRN", "Student Name", "School Year", "Sex"], ["012345678901", "Peña, Ana", "2025–2026", "Female"]];
  const sheet = readImportWorkbook({ originalname: "a.csv", buffer: Buffer.from(toCsv(rows)) });
  const [header, data] = readSheetRows(sheet.Sheets[sheet.SheetNames[0]]);
  const columns = resolveStudentColumns(header.map((cell) => cell.toLowerCase()));
  assert.deepEqual(columns.missing, []);
  assert.deepEqual(columns.read(data), {
    lrn: "012345678901", fname: "Ana", lname: "Peña", sex: "Female", syear_start: "2025", syear_end: "2026",
  });

  const old = resolveStudentColumns(["lrn number", "first name", "last name", "sex", "school year start", "school year end"]);
  assert.deepEqual(old.missingYears, []);
  assert.equal(old.read(["012345678901", "Ana", "Cruz", "F", "2025", "2026"]).syear_end, "2026");
});

test("quarter general average needs every subject graded", () => {
  const record = (q1, q2) => ({ q1_grade: q1, q2_grade: q2, q3_grade: null, q4_grade: null });
  assert.deepEqual(quarterGeneralAverages([record(90, 80), record(85, null), record(85, 80)]), {
    q1: 86.67, q2: null, q3: null, q4: null,
  });
  assert.deepEqual(quarterGeneralAverages([]), { q1: null, q2: null, q3: null, q4: null });
});
