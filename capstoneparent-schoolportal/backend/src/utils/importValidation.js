const XLSX = require("xlsx");
const { parseSex } = require("./importResult");

// Subject titles from Excel files and the database must compare equal regardless
// of case, outer spaces or repeated inner spaces ("ARALING  PANLIPUNAN" == "Araling Panlipunan").
const normalizeSubjectTitle = (value) =>
  String(value ?? "")
    .trim()
    .replace(/\s+/g, " ")
    .toLowerCase();

const IMPORT_EXTENSIONS = [".xlsx", ".csv"];

const isCsvName = (originalName) => String(originalName || "").trim().toLowerCase().endsWith(".csv");

// Returns an error message when the uploaded file name is not .xlsx or .csv, otherwise null.
const getUploadExtensionError = (originalName) => {
  const fileName = String(originalName || "").trim().toLowerCase();
  if (IMPORT_EXTENSIONS.some((extension) => fileName.endsWith(extension))) return null;
  return "Invalid file type. Only .xlsx and .csv files are allowed. Save the file as .xlsx or .csv and try again.";
};

// Excel on Windows often saves CSV as Windows-1252, which would garble names such as "Peña".
const decodeCsv = (buffer) => {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(buffer);
  } catch {
    return new TextDecoder("windows-1252").decode(buffer);
  }
};

const FORMULA_PREFIX = /^[=+\-@\t\r]/;

// CSV cells stay text (raw) so LRNs, dates and names are not reinterpreted.
const readImportWorkbook = ({ buffer, originalname }) =>
  isCsvName(originalname)
    ? XLSX.read(decodeCsv(buffer).replace(/^\uFEFF/, ""), { type: "string", raw: true })
    : XLSX.read(buffer, { type: "buffer" });

const readSheetRows = (worksheet) =>
  XLSX.utils
    .sheet_to_json(worksheet, { header: 1, defval: "", raw: true, blankrows: true, range: 0 })
    // Drop the apostrophe that toCsv adds in front of formula-like text.
    .map((row) =>
      row.map((cell) =>
        typeof cell === "string" && cell.startsWith("'") && FORMULA_PREFIX.test(cell.slice(1))
          ? cell.slice(1)
          : cell,
      ),
    );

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

// A leading tab keeps Excel from turning a 12-digit LRN in a CSV into 1.23457E+11.
const toCsvCell = (value) => {
  if (typeof value !== "string") return value;
  if (/^\d{12}$/.test(value)) return `\t${value}`;
  return FORMULA_PREFIX.test(value) ? `'${value}` : value;
};

const toCsv = (rows) =>
  `\uFEFF${XLSX.utils.sheet_to_csv(XLSX.utils.aoa_to_sheet(rows.map((row) => row.map(toCsvCell))))}`;

const CSV_MIME_TYPE = "text/csv; charset=utf-8";

const toCsvDataUrl = (rows) =>
  `data:text/csv;charset=utf-8;base64,${Buffer.from(toCsv(rows), "utf8").toString("base64")}`;

const QUARTER_HEADER = /^(q[1-4]|(quarter [1-4])|([1-4](st|nd|rd|th)? quarter))$/;
const MONTH_HEADER = /^(jun|june|jul|july|aug|august|sep|sept|september|oct|october|nov|november|dec|december|jan|january|feb|february|mar|march|apr|april)$/;

// A CSV holds one sheet: decide from its headers whether it is a grade or an attendance sheet.
const detectSheetKind = (rows) => {
  const headerIndex = rows.findIndex((row) =>
    row.some((cell) => ["lrn", "lrn number"].includes(normalizeSubjectTitle(cell))),
  );
  if (headerIndex === -1) return null;
  const headers = [...rows[headerIndex], ...(rows[headerIndex + 1] ?? [])].map(normalizeSubjectTitle);
  if (headers.some((header) => QUARTER_HEADER.test(header))) return "grades";
  if (headers.some((header) => MONTH_HEADER.test(header))) return "attendance";
  return null;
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
  isCsvName,
  readImportWorkbook,
  readSheetRows,
  toLrnCellValue,
  describeLrnProblem,
  toCsv,
  toCsvDataUrl,
  CSV_MIME_TYPE,
  detectSheetKind,
  describeIdentityMismatch,
};
