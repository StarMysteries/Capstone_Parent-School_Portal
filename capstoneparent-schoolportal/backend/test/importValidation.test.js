const { test } = require("node:test");
const assert = require("node:assert/strict");
const {
  normalizeSubjectTitle,
  getUploadExtensionError,
} = require("../src/utils/importValidation");

test("subject titles match regardless of case and spacing", () => {
  assert.equal(
    normalizeSubjectTitle("ARALING PANLIPUNAN"),
    normalizeSubjectTitle("  Araling   Panlipunan "),
  );
  assert.notEqual(normalizeSubjectTitle("Math"), normalizeSubjectTitle("Science"));
  assert.equal(normalizeSubjectTitle(null), "");
});

test("only .xlsx uploads pass", () => {
  assert.equal(getUploadExtensionError("Students.XLSX", ".xlsx"), null);
  assert.match(getUploadExtensionError("students.csv", ".xlsx"), /CSV files are not accepted/);
  assert.match(getUploadExtensionError("students.CSV", ".xlsx"), /CSV files are not accepted/);
  assert.match(getUploadExtensionError("students.xls", ".xlsx"), /Only \.xlsx files are allowed/);
  assert.match(getUploadExtensionError(undefined, ".xlsx"), /Invalid file type/);
});
