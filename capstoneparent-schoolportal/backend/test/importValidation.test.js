const { test } = require("node:test");
const assert = require("node:assert/strict");
const {
  normalizeSubjectTitle,
  getUploadExtensionError,
  readImportWorkbook,
  readSheetRows,
  toCsv,
  toLrnCellValue,
  describeLrnProblem,
  detectSheetKind,
  describeIdentityMismatch,
} = require("../src/utils/importValidation");

test("subject titles match regardless of case and spacing", () => {
  assert.equal(
    normalizeSubjectTitle("ARALING PANLIPUNAN"),
    normalizeSubjectTitle("  Araling   Panlipunan "),
  );
  assert.notEqual(normalizeSubjectTitle("Math"), normalizeSubjectTitle("Science"));
  assert.equal(normalizeSubjectTitle(null), "");
});

test("only .xlsx and .csv uploads pass", () => {
  assert.equal(getUploadExtensionError("Students.XLSX"), null);
  assert.equal(getUploadExtensionError("students.CSV"), null);
  assert.match(getUploadExtensionError("students.xls"), /Only \.xlsx and \.csv/);
  assert.match(getUploadExtensionError(undefined), /Invalid file type/);
});

const readCsv = (text, encoding = "utf8") => {
  const wb = readImportWorkbook({ buffer: Buffer.from(text, encoding), originalname: "a.csv" });
  return readSheetRows(wb.Sheets[wb.SheetNames[0]]);
};

test("CSV cells stay text, keep blank rows and decode Windows-1252", () => {
  const rows = readCsv("\uFEFFLRN Number,Student Name\r\n\r\n012345678901,\"Peña, Ana\"\r\n");
  assert.equal(rows[0][0], "LRN Number");
  assert.deepEqual(rows[2], ["012345678901", "Peña, Ana"]);
  assert.equal(readCsv("LRN,Name\n1,Peña", "latin1")[1][1], "Peña");
});

test("generated CSV guards formulas and round-trips LRNs", () => {
  const csv = toCsv([["LRN Number", "Name"], ["123456789012", "=HYPERLINK(1)"]]);
  assert.match(csv, /'=HYPERLINK/);
  assert.match(csv, /\t123456789012/);
  const row = readCsv(csv)[1];
  assert.equal(toLrnCellValue(row[0]), "123456789012");
  assert.equal(row[1], "=HYPERLINK(1)");
});

test("scientific notation LRN expands only when no digit was lost", () => {
  assert.equal(toLrnCellValue("1.23456789012E+11"), "123456789012");
  assert.equal(toLrnCellValue(123456789012), "123456789012");
  assert.equal(toLrnCellValue("1.23457E+11"), "1.23457E+11");
  assert.match(describeLrnProblem("1.23457E+11"), /digits were lost/);
  assert.equal(describeLrnProblem("123456789012"), null);
});

test("CSV sheet kind is detected from headers", () => {
  assert.equal(detectSheetKind([["LRN Number", "Math"], ["", "Q1"]]), "grades");
  assert.equal(detectSheetKind([["LRN Number", "Jun", "Jul"]]), "attendance");
  assert.equal(detectSheetKind([["LRN Number", "Name"]]), null);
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
