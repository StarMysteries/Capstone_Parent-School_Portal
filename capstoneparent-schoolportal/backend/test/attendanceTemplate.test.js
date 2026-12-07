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
