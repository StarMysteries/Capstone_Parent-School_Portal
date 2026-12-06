const { test } = require("node:test");
const assert = require("node:assert/strict");
const { isViewOnlyAdviserGrade } = require("../src/utils/gradeConfig");

test("Grade 3-6 advisers are view-only for grades", () => {
  for (const g of ["Grade 3", "Grade 4", "Grade 5", "Grade 6"]) assert.equal(isViewOnlyAdviserGrade(g), true);
  for (const g of ["Kindergarten", "Grade 1", "Grade 2", "Grade 7", undefined]) assert.equal(isViewOnlyAdviserGrade(g), false);
});
