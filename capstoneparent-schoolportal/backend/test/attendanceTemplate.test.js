const { test } = require("node:test");
const assert = require("node:assert/strict");
const { buildAttendanceTemplate, attendanceTemplateFileName } = require("../src/utils/xlsxTemplates");
const { readXlsx } = require("../src/utils/spreadsheet");

test("attendance template is named after grade level and section", () => {
  assert.equal(attendanceTemplateFileName({ gradeLevel: "Grade 4", section: "Rizal" }), "4-RIZAL_ATTENDANCE.xlsx");
});

test("attendance template lists the class LRNs from row 4 with a TOTAL formula", async () => {
  const students = [
    { lrn_number: "100000000002", fname: "Bea", lname: "Cruz" },
    { lrn_number: "100000000001", fname: "Ana", lname: "Abad" },
  ];
  const sheet = (await readXlsx(await buildAttendanceTemplate({ students }))).getWorksheet("Attendance");
  assert.equal(String(sheet.getCell("A1").value).trim(), "LRN Number");
  assert.equal(String(sheet.getCell("A4").value), "100000000001"); // sorted by name
  assert.equal(String(sheet.getCell("A5").value), "100000000002");
  assert.equal(sheet.getCell("L5").value.formula, "SUM(B5:K5)");
});

test("attendance template pre-fills recorded absences by month", async () => {
  const students = [
    { lrn_number: "100000000001", fname: "Ana", lname: "Abad", absences: { Jun: 2, Sept: 0, Mar: 5 } },
    { lrn_number: "100000000002", fname: "Bea", lname: "Cruz" },
  ];
  const sheet = (await readXlsx(await buildAttendanceTemplate({ students }))).getWorksheet("Attendance");
  assert.equal(sheet.getCell("B4").value, 2); // Jun
  assert.equal(sheet.getCell("E4").value, 0); // Sept
  assert.equal(sheet.getCell("K4").value, 5); // Mar
  assert.equal(sheet.getCell("C4").value, null); // Jul has no record
  assert.equal(sheet.getCell("B5").value, null);
});
