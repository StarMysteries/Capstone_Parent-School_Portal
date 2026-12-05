const { test } = require("node:test");
const assert = require("node:assert/strict");
const {
  normalizeSubjectTitle,
  getUploadExtensionError,
  toLrnCellValue,
  describeLrnProblem,
  describeIdentityMismatch,
} = require("../src/utils/importValidation");
const { readXlsx, firstWorksheet, readSheetRows, writeXlsx } = require("../src/utils/spreadsheet");

test("subject titles match regardless of case and spacing", () => {
  assert.equal(
    normalizeSubjectTitle("ARALING PANLIPUNAN"),
    normalizeSubjectTitle("  Araling   Panlipunan "),
  );
  assert.notEqual(normalizeSubjectTitle("Math"), normalizeSubjectTitle("Science"));
  assert.equal(normalizeSubjectTitle(null), "");
});

test("only .xlsx uploads pass", () => {
  assert.equal(getUploadExtensionError("Students.XLSX"), null);
  assert.match(getUploadExtensionError("students.csv"), /CSV files are not accepted/);
  assert.match(getUploadExtensionError("students.CSV"), /CSV files are not accepted/);
  assert.match(getUploadExtensionError("students.xls"), /Only \.xlsx files are allowed/);
  assert.match(getUploadExtensionError(undefined), /Invalid file type/);
});

test("readXlsx rejects empty, CSV, and OLE files and round-trips UTF-8 and blank rows", async () => {
  await assert.rejects(() => readXlsx(Buffer.alloc(0)), /empty/);
  await assert.rejects(() => readXlsx(Buffer.from("LRN,Name\n1,Ana\n")), /not a valid \.xlsx/);
  await assert.rejects(
    () => readXlsx(Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0, 0])),
    /password protected|97-2003/,
  );

  const buf = await writeXlsx([
    ["Sheet1", [["LRN Number", "Student Name"], [], ["012345678901", "Peña, Ana"]]],
  ]);
  const wb = await readXlsx(buf);
  const rows = readSheetRows(firstWorksheet(wb));
  assert.deepEqual(rows[0], ["LRN Number", "Student Name"]);
  assert.deepEqual(rows[1], ["", ""]);
  assert.deepEqual(rows[2], ["012345678901", "Peña, Ana"]);
});

test("writeXlsx stores formula-like strings as plain text", async () => {
  const buf = await writeXlsx([
    ["Sheet1", [["LRN Number", "Name"], ["123456789012", "=HYPERLINK(1)"]]],
  ]);
  const wb = await readXlsx(buf);
  const rows = readSheetRows(firstWorksheet(wb));
  assert.equal(toLrnCellValue(rows[1][0]), "123456789012");
  assert.equal(rows[1][1], "=HYPERLINK(1)");
});

test("scientific notation LRN expands only when no digit was lost", () => {
  assert.equal(toLrnCellValue("1.23456789012E+11"), "123456789012");
  assert.equal(toLrnCellValue(123456789012), "123456789012");
  assert.equal(toLrnCellValue("1.23457E+11"), "1.23457E+11");
  assert.match(describeLrnProblem("1.23457E+11"), /digits were lost/);
  assert.equal(describeLrnProblem("123456789012"), null);
});

test("name and sex mismatches are reported with expected and got", () => {
  const student = { fname: "Juan Miguel", lname: "Dela Cruz", sex: "M" };
  for (const name of ["Dela Cruz, Juan Miguel", "  juan   MIGUEL dela cruz ", "DELA CRUZ,JUAN MIGUEL"]) {
    assert.equal(describeIdentityMismatch(student, { name, sex: "male" }), null);
  }
  assert.equal(describeIdentityMismatch(student, { name: "", sex: "" }), null);
  assert.equal(
    describeIdentityMismatch({ fname: "Ana", lname: "Cruz, Jr.", sex: "F" }, { name: "Cruz, Jr., Ana" }),
    null,
  );
  assert.equal(describeIdentityMismatch(student, { fname: "juan miguel", lname: "DELA CRUZ" }), null);
  const wrong = describeIdentityMismatch(student, { name: "Santos, Juan", sex: "F" });
  assert.equal(wrong.field, "Student Name");
  assert.match(wrong.reason, /expected "Dela Cruz, Juan Miguel", got "Santos, Juan"/);
  assert.match(wrong.reason, /Sex: expected "Male", got "F"/);
  assert.equal(describeIdentityMismatch(student, { lname: "Cruz" }).field, "Last Name");
});
