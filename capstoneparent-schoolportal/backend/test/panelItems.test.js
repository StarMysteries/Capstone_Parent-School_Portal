const { test } = require("node:test");
const assert = require("node:assert/strict");
const { toTitleCaseName } = require("../src/utils/titleCase");
const { parseSchoolYear, resolveStudentColumns } = require("../src/utils/importValidation");
const { readXlsx, firstWorksheet, readSheetRows } = require("../src/utils/spreadsheet");
const { buildStudentList, studentListRow } = require("../src/utils/xlsxTemplates");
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

test("exported styled .xlsx and two-year layouts both read cleanly", async () => {
  const student = {
    fname: "ana",
    lname: "peña",
    sex: "F",
    lrn_number: "012345678901",
    grade_level: { grade_level: "Grade 1" },
    syear_start: 2025,
    syear_end: 2026,
  };
  const buffer = await buildStudentList(
    [[...studentListRow(student), "Rizal", "ENROLLED"]],
    ["Section", "Status"],
  );
  const wb = await readXlsx(buffer);
  const [header, data] = readSheetRows(firstWorksheet(wb));
  const columns = resolveStudentColumns(header.map((cell) => String(cell).trim().toLowerCase()));
  assert.deepEqual(columns.missing, []);
  assert.deepEqual(columns.missingYears, []);
  assert.deepEqual(columns.read(data), {
    lrn: "012345678901",
    fname: "ANA",
    lname: "PEÑA",
    sex: "Female",
    syear_start: "2025",
    syear_end: "2026",
  });

  const combined = resolveStudentColumns(["lrn", "student name", "school year", "sex"]);
  assert.deepEqual(combined.read(["012345678901", "Peña, Ana", "2025–2026", "Female"]), {
    lrn: "012345678901",
    fname: "Ana",
    lname: "Peña",
    sex: "Female",
    syear_start: "2025",
    syear_end: "2026",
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

test("faculty names are saved in UPPERCASE", () => {
  const { toUpperCaseName } = require("../src/utils/titleCase");
  assert.equal(toUpperCaseName("  juan   dela cruz "), "JUAN DELA CRUZ");
  assert.equal(toUpperCaseName("peña"), "PEÑA");
});

test("template download names are UPPERCASE with & and - kept", () => {
  const { adviserTemplateFileName, subjectTemplateFileName } = require("../src/utils/xlsxTemplates");
  assert.equal(adviserTemplateFileName({ gradeLevel: "Grade 7", section: "Rizal" }), "7-RIZAL_GRADES&ATTENDANCE.xlsx");
  assert.equal(
    subjectTemplateFileName({ gradeLevel: "7", section: "Rizal", subject: "Araling/Panlipunan: 7" }),
    "7-RIZAL_ARALING_PANLIPUNAN__7_GRADES.xlsx",
  );
});
