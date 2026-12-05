const { parseSex } = require("./importResult");

// Subject titles from Excel files and the database must compare equal regardless
// of case, outer spaces or repeated inner spaces ("ARALING  PANLIPUNAN" == "Araling Panlipunan").
const normalizeSubjectTitle = (value) =>
  String(value ?? "")
    .trim()
    .replace(/\s+/g, " ")
    .toLowerCase();

// Returns an error message when the uploaded file name is not .xlsx, otherwise null.
const getUploadExtensionError = (originalName) => {
  const fileName = String(originalName || "").trim().toLowerCase();
  if (fileName.endsWith(".xlsx")) return null;
  if (fileName.endsWith(".csv")) {
    return "CSV files are not accepted. Open the file in Excel, save it as Excel Workbook (.xlsx) and upload it again.";
  }
  return "Invalid file type. Only .xlsx files are allowed. Save the file as Excel Workbook (.xlsx) and try again.";
};

const SCIENTIFIC_NOTATION = /^(\d+)(?:\.(\d+))?e\+?(\d+)$/i;

// Expands scientific notation only when every digit survived; otherwise the text is
// returned unchanged so that describeLrnProblem can reject the row.
const toLrnCellValue = (value) => {
  if (typeof value === "number" && Number.isFinite(value)) return Math.trunc(value).toString();
  const text = String(value ?? "").trim();
  const match = text.match(SCIENTIFIC_NOTATION);
  if (match && match[1].length + (match[2] ?? "").length >= Number(match[3]) + 1) {
    return Math.trunc(Number(text)).toString();
  }
  return text;
};

const describeLrnProblem = (lrn) =>
  SCIENTIFIC_NOTATION.test(String(lrn ?? "").trim())
    ? `LRN "${lrn}" is in scientific notation and digits were lost. Format the LRN column as Text, type the full 12-digit LRN and save the file again.`
    : null;

const SCHOOL_YEAR_RANGE = /^(\d{4})\s*[-\u2013\u2014]\s*(\d{4})$/;

// "2025–2026" (en dash, em dash or hyphen). Unreadable text is kept in syear_start so
// that row validation rejects it and quotes what was typed.
const parseSchoolYear = (value) => {
  const text = String(value ?? "").trim();
  const match = text.match(SCHOOL_YEAR_RANGE);
  return match ? { syear_start: match[1], syear_end: match[2] } : { syear_start: text, syear_end: "" };
};

// "Last, First"; without a comma the first name is left blank so the row is rejected.
const splitStudentName = (value) => {
  const text = String(value ?? "").trim();
  const comma = text.lastIndexOf(",");
  return comma === -1
    ? { fname: "", lname: text }
    : { fname: text.slice(comma + 1).trim(), lname: text.slice(0, comma).trim() };
};

/**
 * Finds the student-list columns in normalised headers. Accepts the blank template
 * layout and the exported one (LRN, Student Name, School Year).
 */
const resolveStudentColumns = (headers) => {
  const find = (...aliases) => headers.findIndex((header) => aliases.includes(header));
  const lrn = find("lrn number", "lrn");
  const first = find("first name");
  const last = find("last name");
  const name = find("student name");
  const sex = find("sex", "gender");
  const year = find("school year");
  const start = find("school year start");
  const end = find("school year end");
  const useFullName = first === -1 && last === -1 && name !== -1;

  const missing = [
    ["LRN Number", lrn],
    ["First Name", useFullName ? name : first],
    ["Last Name", useFullName ? name : last],
    ["Sex", sex],
  ]
    .filter(([, index]) => index === -1)
    .map(([label]) => label);

  const cell = (cols, index) => (index === -1 ? "" : String(cols[index] ?? "").trim());
  const read = (cols) => ({
    lrn: toLrnCellValue(cols[lrn]),
    ...(useFullName ? splitStudentName(cell(cols, name)) : { fname: cell(cols, first), lname: cell(cols, last) }),
    sex: cell(cols, sex),
    ...(start === -1 && end === -1 && year !== -1
      ? parseSchoolYear(cell(cols, year))
      : { syear_start: cell(cols, start), syear_end: cell(cols, end) }),
  });

  const missingYears =
    year !== -1
      ? []
      : [["School Year Start", start], ["School Year End", end]]
          .filter(([, index]) => index === -1)
          .map(([label]) => label);

  return { missing, missingYears, read };
};

const normalizeName = (value) =>
  String(value ?? "")
    .normalize("NFC")
    .toLowerCase()
    .replace(/[.,]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

const fullNameMatches = (student, name) => {
  const firstLast = normalizeName(`${student.fname} ${student.lname}`);
  const comma = name.indexOf(",");
  if (comma === -1) return normalizeName(name) === firstLast;
  // "Last, First"; the second check covers surnames that contain a comma ("Cruz, Jr.").
  return (
    normalizeName(`${name.slice(comma + 1)} ${name.slice(0, comma)}`) === firstLast ||
    normalizeName(name) === normalizeName(`${student.lname} ${student.fname}`)
  );
};

const sexLabel = (value) => ({ M: "Male", F: "Female" })[parseSex(value)] ?? String(value);

/**
 * Compares the name and sex cells of a row with the stored student that owns its LRN.
 * Blank cells are not checked. Returns { field, reason } or null.
 */
const describeIdentityMismatch = (student, { name, fname, lname, sex } = {}) => {
  const problems = [];
  const differs = (label, expected, got) => {
    problems.push({ field: label, text: `${label}: expected "${expected}", got "${got}"` });
  };

  const fullName = String(name ?? "").trim();
  if (fullName && !fullNameMatches(student, fullName)) {
    differs("Student Name", `${student.lname}, ${student.fname}`, fullName);
  }
  for (const [label, got, expected] of [
    ["First Name", fname, student.fname],
    ["Last Name", lname, student.lname],
  ]) {
    const text = String(got ?? "").trim();
    if (text && normalizeName(text) !== normalizeName(expected)) differs(label, expected, text);
  }
  const rawSex = String(sex ?? "").trim();
  if (rawSex && parseSex(rawSex) !== parseSex(student.sex)) {
    differs("Sex", sexLabel(student.sex), rawSex);
  }

  if (problems.length === 0) return null;
  return {
    field: problems[0].field,
    reason: `The LRN exists but the student details do not match, so this row was skipped. ${problems.map((p) => p.text).join("; ")}. Fix the file or correct the student record.`,
  };
};

module.exports = {
  normalizeSubjectTitle,
  getUploadExtensionError,
  toLrnCellValue,
  describeLrnProblem,
  describeIdentityMismatch,
  parseSchoolYear,
  resolveStudentColumns,
};
