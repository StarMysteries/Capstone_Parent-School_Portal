/**
 * Pre-filled downloads built from the school's styled .xlsx templates.
 *
 * Each template is read from template storage first (so a re-styled copy can be
 * swapped in without a deploy) and falls back to the copy bundled in
 * backend/templates/ when storage is unreachable or holds a different layout.
 * The cell coordinates below match those templates; the importers read the
 * filled files back.
 */
const fs = require("fs/promises");
const path = require("path");
const { downloadFileBuffer } = require("./supabaseStorage");
const { loadTemplate, writeTemplate, fillRows } = require("./spreadsheet");
const { toUpperCaseName } = require("./titleCase");

const templateBucket = () =>
  process.env.SUPABASE_BUCKET_TEMPLATES || process.env.SUPABASE_BUCKET_TEACHER || "teacher-files";

const TEMPLATES = {
  adviser: {
    envPath: "SUPABASE_ADVISER_GRADES_ATTENDANCE_TEMPLATE_PATH",
    defaultPath: "class-adviser/ClassAdviser_Grades-Attendance_Template.xlsx",
    file: "ClassAdviser_Grades-Attendance_Template.xlsx",
    expect: { "Grades Template": "LRN Number", Attendance: "LRN Number" },
  },
  attendance: {
    envPath: "SUPABASE_ADVISER_ATTENDANCE_TEMPLATE_PATH",
    defaultPath: "class-adviser/ClassAdviser_Attendance_Template.xlsx",
    file: "ClassAdviser_Attendance_Template.xlsx",
    expect: { Attendance: "LRN Number" },
  },
  subject: {
    envPath: "SUPABASE_SUBJECT_TEACHER_TEMPLATE_PATH",
    defaultPath: "subject-teacher/SubjectTeacher_Grades_Template.xlsx",
    file: "SubjectTeacher_Grades_Template.xlsx",
    expect: { "Grades Template": "LRN Number" },
  },
  studentList: {
    envPath: "SUPABASE_STUDENT_IMPORT_TEMPLATE_PATH",
    defaultPath: null,
    file: "StudentList_Template.xlsx",
    expect: { main: "First Name" },
  },
};

const storagePathOf = (key) => process.env[TEMPLATES[key].envPath] || TEMPLATES[key].defaultPath;

const readBundledTemplate = (key) =>
  fs.readFile(path.join(__dirname, "../../templates", TEMPLATES[key].file));

const hasExpectedLayout = (workbook, key) =>
  Object.entries(TEMPLATES[key].expect).every(
    ([sheet, a1]) => String(workbook.getWorksheet(sheet)?.getCell("A1").value ?? "").trim() === a1,
  );

const readTemplateBuffer = async (key) => {
  const storagePath = storagePathOf(key);
  if (storagePath && storagePath.toLowerCase().endsWith(".xlsx")) {
    try {
      const buffer = await downloadFileBuffer(templateBucket(), storagePath);
      const workbook = await loadTemplate(buffer);
      if (hasExpectedLayout(workbook, key)) return buffer;
      console.warn(`Stored template ${storagePath} has an unexpected layout; using the bundled copy.`);
    } catch {
      // Storage not configured or unreachable: use the bundled copy.
    }
  }
  return readBundledTemplate(key);
};

const openTemplate = async (key) => loadTemplate(await readTemplateBuffer(key));

const SEX_LABELS = { M: "Male", F: "Female" };

// [LRN, "Last, First"], sorted by name; LRNs stay text so no digit is lost.
const sortedStudents = (students = []) =>
  [...students].sort((a, b) => `${a.lname} ${a.fname}`.localeCompare(`${b.lname} ${b.fname}`));

const studentRows = (students = []) =>
  sortedStudents(students).map((student) => [String(student.lrn_number ?? ""), `${student.lname}, ${student.fname}`]);

// Grades sheets: A1:A2 LRN, B1:B2 Student Name, then one block per subject with
// the name merged over 4 columns on row 1 and Q1-Q4 on row 2. Students from row 3.
const FIRST_SUBJECT_COL = 3;
const GRADE_DATA_ROW = 3;

const clone = (value) => structuredClone(value ?? {});

// Keeps one 4-column block per subject: unused template blocks are removed,
// extra subjects copy the look of the last template block.
const fitSubjectBlocks = (sheet, subjects) => {
  let templateBlocks = 0;
  while (sheet.getCell(2, FIRST_SUBJECT_COL + templateBlocks * 4).value === "Q1") templateBlocks += 1;
  if (!subjects.length || !templateBlocks) return;

  const lastBlock = FIRST_SUBJECT_COL + (templateBlocks - 1) * 4;
  for (let k = 0; k < Math.max(subjects.length, templateBlocks); k += 1) {
    const col = FIRST_SUBJECT_COL + k * 4;
    if (k >= subjects.length) {
      sheet.unMergeCells(1, col, 1, col + 3);
      sheet.eachRow({ includeEmpty: true }, (row) => {
        for (let j = 0; j < 4; j += 1) {
          const cell = row.findCell(col + j);
          if (cell) {
            cell.value = null;
            cell.style = {};
          }
        }
      });
      continue;
    }
    if (k >= templateBlocks) {
      const sourceBlock =
        templateBlocks >= 2
          ? FIRST_SUBJECT_COL + (k % 2) * 4
          : lastBlock;
      sheet.eachRow({ includeEmpty: true }, (row) => {
        for (let j = 0; j < 4; j += 1) {
          const source = row.findCell(sourceBlock + j);
          if (source) row.getCell(col + j).style = clone(source.style);
        }
      });
      for (let j = 0; j < 4; j += 1) {
        sheet.getColumn(col + j).width = sheet.getColumn(sourceBlock + j).width;
        sheet.getCell(2, col + j).value = `Q${j + 1}`;
      }
      sheet.mergeCells(1, col, 1, col + 3);
    }
    sheet.getCell(1, col).value = subjects[k];
  }
};

/** Subject teacher sheet for one subject, pre-filled with its students. */
const buildSubjectTemplate = async ({ subjectName, students = [] } = {}) => {
  const workbook = await openTemplate("subject");
  const sheet = workbook.getWorksheet("Grades Template");
  if (subjectName) sheet.getCell("C1").value = subjectName;
  fillRows(sheet, GRADE_DATA_ROW, studentRows(students));
  return writeTemplate(workbook);
};

// Attendance: A1:A2 LRN, months on row 2 (B-K), TOTAL in L with =SUM(B:K),
// row 3 holds the number of school days, students from row 4.
const ATTENDANCE_DATA_ROW = 4;
const TOTAL_COL = 12;
// Month columns B-K, in the order the import reads them.
const ATTENDANCE_MONTHS = ["Jun", "Jul", "Aug", "Sept", "Oct", "Nov", "Dec", "Jan", "Feb", "Mar"];

// Fills the Attendance sheet with the class's LRNs and any recorded absences (student.absences by month),
// extending the TOTAL formula past the template's rows.
const fillAttendanceSheet = (workbook, students) => {
  const attendance = workbook.getWorksheet("Attendance");
  fillRows(
    attendance,
    ATTENDANCE_DATA_ROW,
    sortedStudents(students).map((student, i) => {
      const r = ATTENDANCE_DATA_ROW + i;
      const values = [String(student.lrn_number ?? "")];
      ATTENDANCE_MONTHS.forEach((month, j) => {
        const absent = student.absences?.[month];
        if (absent != null) values[1 + j] = absent;
      });
      // Rows past the template's formula range get the same TOTAL formula.
      if (attendance.getCell(r, TOTAL_COL).value == null) values[TOTAL_COL - 1] = { formula: `SUM(B${r}:K${r})` };
      return values;
    }),
  );
};

/** Attendance-only workbook (Grade 3-6 advisers), pre-filled with the class's LRNs. */
const buildAttendanceTemplate = async ({ students = [] } = {}) => {
  const workbook = await openTemplate("attendance");
  fillAttendanceSheet(workbook, students);
  return writeTemplate(workbook);
};

/** Class adviser workbook (Grades + Attendance), pre-filled with subjects and students. */
const buildAdviserTemplate = async ({ subjects = [], students = [] } = {}) => {
  const workbook = await openTemplate("adviser");
  const grades = workbook.getWorksheet("Grades Template");
  const rows = studentRows(students);
  // A3 in the source template lost its border/font from an edit; match A4 before copying row 3 styles.
  if (grades.getCell("A4").style?.border && !grades.getCell("A3").style?.border?.top) {
    grades.getCell("A3").style = clone(grades.getCell("A4").style);
  }
  fitSubjectBlocks(grades, subjects);
  fillRows(grades, GRADE_DATA_ROW, rows);

  fillAttendanceSheet(workbook, students);
  return writeTemplate(workbook);
};

const STUDENT_LIST_DATA_ROW = 2;

/**
 * Student list in the import template layout (First Name, Last Name, Sex,
 * LRN Number, Grade Level, School Year). extraHeaders are appended after the
 * template columns with the look of its last header cell.
 */
const buildStudentList = async (rows, extraHeaders = []) => {
  const workbook = await openTemplate("studentList");
  const sheet = workbook.getWorksheet("main");
  const lastCol = sheet.getRow(1).cellCount;
  const templateColumn = sheet.getColumn(lastCol);
  extraHeaders.forEach((header, j) => {
    const colIndex = lastCol + 1 + j;
    const col = sheet.getColumn(colIndex);
    col.style = clone(templateColumn.style);
    col.width = templateColumn.width;
    const cell = sheet.getCell(1, colIndex);
    cell.value = header;
    cell.style = clone(sheet.getCell(1, lastCol).style);
    sheet.getCell(STUDENT_LIST_DATA_ROW, colIndex).style = clone(
      sheet.getCell(STUDENT_LIST_DATA_ROW, lastCol).style,
    );
  });
  fillRows(sheet, STUDENT_LIST_DATA_ROW, rows);
  return writeTemplate(workbook);
};

const studentListRow = (student) => [
  toUpperCaseName(student.fname ?? ""),
  toUpperCaseName(student.lname ?? ""),
  SEX_LABELS[student.sex] ?? "",
  String(student.lrn_number ?? ""),
  student.grade_level?.grade_level ?? "",
  `${student.syear_start}–${student.syear_end}`,
];

// Download names are UPPERCASE: 7-RIZAL_GRADES&ATTENDANCE.xlsx, 7-RIZAL_MATH_GRADES.xlsx.
// Unsafe filename characters become "_"; "&" and "-" stay.
const fileNamePart = (value) =>
  String(value ?? "")
    .normalize("NFC")
    .trim()
    .replace(/^grade\s*/i, "")
    .replace(/[<>:"/\\|?*\x00-\x1F]/g, "_")
    .replace(/\s+/g, "_")
    .toUpperCase();

const classPart = ({ gradeLevel, section }) =>
  [fileNamePart(gradeLevel), fileNamePart(section)].filter(Boolean).join("-");

const adviserTemplateFileName = (info) =>
  [classPart(info), "GRADES&ATTENDANCE"].filter(Boolean).join("_") + ".xlsx";

const attendanceTemplateFileName = (info) =>
  [classPart(info), "ATTENDANCE"].filter(Boolean).join("_") + ".xlsx";

const subjectTemplateFileName = (info) =>
  [classPart(info), fileNamePart(info.subject), "GRADES"].filter(Boolean).join("_") + ".xlsx";

module.exports = {
  adviserTemplateFileName,
  attendanceTemplateFileName,
  subjectTemplateFileName,
  readBundledTemplate,
  readTemplateBuffer,
  buildSubjectTemplate,
  buildAdviserTemplate,
  buildAttendanceTemplate,
  buildStudentList,
  studentListRow,
};
