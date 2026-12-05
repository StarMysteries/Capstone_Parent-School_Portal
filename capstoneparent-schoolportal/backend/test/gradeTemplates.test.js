const { test } = require("node:test");
const assert = require("node:assert/strict");
const { loadTemplate, writeTemplate } = require("../src/utils/spreadsheet");
const {
  readBundledTemplate,
  buildSubjectTemplate,
  buildAdviserTemplate,
  buildStudentList,
  studentListRow,
} = require("../src/utils/xlsxTemplates");

// Stub the database-backed modules so templates can be generated and parsed back.
const stub = (modulePath, exports) => {
  const id = require.resolve(modulePath);
  require.cache[id] = { id, filename: id, loaded: true, exports };
};

const students = [
  { lrn_number: "012345678901", fname: "Ana", lname: "Peña", sex: "F", syear_start: 2025, syear_end: 2026, status: "ENROLLED", section_name: "Rizal", grade_level: { grade_level: "Grade 1" } },
  { lrn_number: "123456789012", fname: "Juan", lname: "Dela Cruz", sex: "M", syear_start: 2025, syear_end: 2026, status: "ENROLLED", section_name: "Rizal", grade_level: { grade_level: "Grade 1" } },
];
let importedGrades, importedAttendance;

stub("../src/utils/supabaseStorage", {
  downloadFileBuffer: async () => {
    throw new Error("offline");
  },
  createSignedUrlForPath: async () => {
    throw new Error("offline");
  },
});
stub("../src/services/classes.service", {
  getSubjectTemplateData: async () => ({ subjectName: "Filipino", gradeLevel: "Grade 7", section: "Rizal", students }),
  getClassTemplateData: async () => ({ gradeLevel: "Grade 7", section: "Rizal", subjects: ["Filipino", "Mathematics"], students }),
  authorizeSubjectImport: async () => {},
  authorizeClassGradeImport: async () => {},
  importGrades: async (_id, rows) => {
    importedGrades = rows;
    return { counts: { added: rows.length, replaced: 0, unchanged: 0 }, failures: [], warnings: [], records: [] };
  },
  importClassGrades: async (_id, rows) => {
    importedGrades = rows;
    return { counts: { added: rows.length, replaced: 0, unchanged: 0 }, failures: [], warnings: [], records: [] };
  },
  importAttendance: async (rows) => {
    importedAttendance = rows;
    return { counts: { added: rows.length, replaced: 0, unchanged: 0 }, failures: [], warnings: [], records: [] };
  },
  importClassWorkbook: async (_id, gradeRows, attendanceRows) => {
    importedGrades = gradeRows;
    importedAttendance = attendanceRows;
    return {
      counts: { added: gradeRows.length + attendanceRows.length, replaced: 0, unchanged: 0 },
      failures: [],
      warnings: [],
      gradeRecords: [],
      attendanceRecords: [],
    };
  },
});
const controller = require("../src/controllers/classes.controller");

const call = async (handler, req) => {
  const res = {
    statusCode: 200,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };
  await controller[handler](req, res, (error) => { throw error; });
  return res.body;
};

test("subject teacher prefilled .xlsx preserves real template styling and round-trips", async () => {
  const origWb = await loadTemplate(await readBundledTemplate("subject"));
  const origSheet = origWb.getWorksheet("Grades Template");

  const { data } = await call("downloadSubjectGradeSheetTemplate", { query: { srecord_id: "1" } });
  assert.equal(data.fileName, "7-RIZAL_FILIPINO_GRADES.xlsx");
  const buffer = Buffer.from(data.downloadUrl.split("base64,")[1], "base64");

  const wb = await loadTemplate(buffer);
  const sheet = wb.getWorksheet("Grades Template");
  assert.deepEqual([...sheet.model.merges].sort(), [...origSheet.model.merges].sort());
  assert.deepEqual(sheet.getCell("A1").style.fill, origSheet.getCell("A1").style.fill);
  assert.equal(sheet.getColumn(1).width, origSheet.getColumn(1).width);
  assert.equal(sheet.getColumn(2).width, origSheet.getColumn(2).width);
  assert.equal(sheet.getCell("C1").value, "Filipino");
  // Sorted alphabetically by "Last, First": Dela Cruz before Peña
  assert.equal(sheet.getCell("A3").value, "123456789012");
  assert.equal(sheet.getCell("B3").value, "Dela Cruz, Juan");
  assert.equal(sheet.getCell("A4").value, "012345678901");
  assert.equal(sheet.getCell("B4").value, "Peña, Ana");

  // Fill Q1-Q4 for Ana on row 4 and import back
  sheet.getCell("C4").value = 88;
  sheet.getCell("D4").value = 90;
  sheet.getCell("E4").value = 89;
  sheet.getCell("F4").value = 91;
  const filled = await writeTemplate(wb);

  importedGrades = undefined;
  const body = await call("importSubjectGrades", {
    params: { id: "1" },
    file: { originalname: data.fileName, buffer: filled },
  });
  assert.equal(body.success, true, body.message);
  const anaRow = importedGrades.find((r) => r.lrn === "012345678901");
  assert.equal(anaRow.subject_title, "Filipino");
  assert.equal(anaRow.name, "Peña, Ana");
  assert.deepEqual([anaRow.q1, anaRow.q2, anaRow.q3, anaRow.q4], ["88", "90", "89", "91"]);
});

test("adviser prefilled .xlsx preserves real styling, fits subject blocks, keeps SUM formulas, and round-trips", async () => {
  const origWb = await loadTemplate(await readBundledTemplate("adviser"));
  const origGrades = origWb.getWorksheet("Grades Template");
  const origAtt = origWb.getWorksheet("Attendance");

  const { data } = await call("downloadGradeSheetTemplate", { query: { clist_id: "1" } });
  assert.equal(data.fileName, "7-RIZAL_GRADES&ATTENDANCE.xlsx");
  const buffer = Buffer.from(data.downloadUrl.split("base64,")[1], "base64");

  const wb = await loadTemplate(buffer);
  const grades = wb.getWorksheet("Grades Template");
  const att = wb.getWorksheet("Attendance");

  // Frozen panes, alternating fills, borders, and trimmed unused subject blocks
  assert.equal(grades.views[0].state, "frozen");
  assert.equal(att.views[0].state, "frozen");
  assert.deepEqual([...grades.model.merges].sort(), ["A1:A2", "B1:B2", "C1:F1", "G1:J1"]);
  assert.deepEqual(grades.getCell("C1").style.fill, origGrades.getCell("C1").style.fill);
  assert.deepEqual(grades.getCell("G1").style.fill, origGrades.getCell("G1").style.fill);
  assert.ok(grades.getCell("A3").style.border?.top);
  assert.equal(att.getColumn(1).width, origAtt.getColumn(1).width);

  // Fill Mathematics Q1=92 for Ana (row 4, col G) and Jun=2 absences on Attendance (row 5, col B)
  grades.getCell("G4").value = 92;
  att.getCell("B5").value = 2;
  const filled = await writeTemplate(wb);

  importedGrades = undefined;
  importedAttendance = undefined;
  const body = await call("importClassWorkbook", {
    params: { id: "1" },
    file: { originalname: data.fileName, buffer: filled },
  });
  assert.equal(body.success, true, body.message);
  assert.equal(importedGrades.length, 1);
  assert.equal(importedGrades[0].subject_title, "Mathematics");
  assert.equal(importedGrades[0].lrn, "012345678901");
  assert.equal(importedGrades[0].q1, "92");

  const anaAtt = importedAttendance.find((r) => r.lrn === "012345678901");
  assert.deepEqual(anaAtt.absences, { Jun: "2" });
});

test("adviser template extends alternating blocks past 8 subjects and SUM formulas past 30 students", async () => {
  const tenSubjects = Array.from({ length: 10 }, (_, i) => `Subject ${i + 1}`);
  const manyStudents = Array.from({ length: 35 }, (_, i) => ({
    lrn_number: String(100000000000 + i),
    fname: `Student${i}`,
    lname: `Last${String(i).padStart(2, "0")}`,
    sex: "F",
  }));
  const buffer = await buildAdviserTemplate({ subjects: tenSubjects, students: manyStudents });
  const wb = await loadTemplate(buffer);
  const grades = wb.getWorksheet("Grades Template");
  const att = wb.getWorksheet("Attendance");

  assert.equal(grades.getCell("AI1").value, "Subject 9");
  assert.equal(grades.getCell("AM1").value, "Subject 10");
  assert.deepEqual(grades.getCell("AI1").style.fill, grades.getCell("C1").style.fill);
  assert.deepEqual(grades.getCell("AM1").style.fill, grades.getCell("G1").style.fill);
  assert.deepEqual(att.getCell("L38").value, { formula: "SUM(B38:K38)" });
});

test("student list export preserves real template styling on extra Section and Status columns", async () => {
  const origWb = await loadTemplate(await readBundledTemplate("studentList"));
  const origSheet = origWb.getWorksheet("main");

  const buffer = await buildStudentList(
    students.map((s) => [...studentListRow(s), s.section_name, s.status]),
    ["Section", "Status"],
  );
  const wb = await loadTemplate(buffer);
  const sheet = wb.getWorksheet("main");
  assert.deepEqual(sheet.getCell("G1").style.fill, origSheet.getCell("F1").style.fill);
  assert.deepEqual(sheet.getCell("H1").style.fill, origSheet.getCell("F1").style.fill);
  assert.deepEqual(sheet.getCell("G2").style.alignment, sheet.getCell("F2").style.alignment);
  assert.deepEqual(sheet.getCell("H2").style.alignment, sheet.getCell("F2").style.alignment);
  assert.equal(sheet.getColumn(7).width, origSheet.getColumn(6).width);
  assert.equal(sheet.getColumn(8).width, origSheet.getColumn(6).width);
});
