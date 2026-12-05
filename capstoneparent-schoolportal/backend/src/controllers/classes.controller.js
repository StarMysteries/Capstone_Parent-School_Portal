const classesService = require("../services/classes.service");
const path = require("path");
const fs = require("fs");
const XLSX = require("xlsx");
const {
  normalizeSubjectTitle,
  getUploadExtensionError,
  isCsvName,
  readImportWorkbook,
  readSheetRows,
  toLrnCellValue,
  toCsvDataUrl,
  detectSheetKind,
} = require("../utils/importValidation");
const {
  ImportError,
  buildImportBody,
  sendImportError,
  fileError,
  describeMissingColumns,
} = require("../utils/importResult");
const { createSignedUrlForPath } = require("../utils/supabaseStorage");

const sendTemplateFile = (res, filename) => {
  const filePath = path.join(__dirname, "../../templates", filename);

  if (!fs.existsSync(filePath)) {
    return res.status(404).json({ message: "Template file not found" });
  }

  return res.download(filePath, filename);
};

const normalizeHeader = (value) =>
  String(value ?? "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");

const toCellValue = (value) => String(value ?? "").trim();

const isNumericIdentifier = (value) => /^\d+$/.test(String(value ?? "").trim());

const readFirstWorksheetRows = (file) => {
  const workbook = readImportWorkbook(file);
  const firstSheetName = workbook.SheetNames[0];

  if (!firstSheetName) {
    throw new ImportError(
      "The workbook has no worksheets. Use the downloaded template and upload it again.",
    );
  }

  return readSheetRows(workbook.Sheets[firstSheetName]);
};

const NAME_HEADERS = ["student name", "full name", "student", "learner name", "name"];
const SEX_HEADERS = ["gender", "sex"];

const findHeaderIndex = (headers, aliases) =>
  headers.findIndex((header) => aliases.includes(header));

const isBlankRow = (cols) => !cols.some((cell) => toCellValue(cell));

// Maps data rows (skipping blank ones) and tags each with its Excel row number (header = row 1).
// Grade and attendance sheets are both read from row 1 (1-based).
const GRADES_START_ROW = 1;
const ATTENDANCE_START_ROW = 1;

const mapDataRows = (worksheetRows, startIndex, mapper, rowOffset = 0) => {
  const mapped = [];
  for (let index = startIndex; index < worksheetRows.length; index += 1) {
    const cols = worksheetRows[index];
    if (isBlankRow(cols)) continue;
    const result = mapper(cols);
    if (result) mapped.push({ rowNumber: index + 1 + rowOffset, ...result });
  }
  return mapped;
};

const SUBJECT_GRADE_EXPECTED_COLUMNS = ["LRN Number", "Subject Title (optional)", "Q1", "Q2", "Q3", "Q4"];

const parseSubjectGradeWorksheetRows = (allWorksheetRows) => {
  const rowOffset = GRADES_START_ROW - 1;
  const worksheetRows = allWorksheetRows.slice(rowOffset);
  if (!worksheetRows.length || worksheetRows.every(isBlankRow)) {
    throw new ImportError(
      `The worksheet has no data from row ${GRADES_START_ROW}. Put the header row (LRN Number, Q1, Q2, Q3, Q4) on row ${GRADES_START_ROW} and the student grades below it, then upload it again.`,
    );
  }

  const firstRowHeaders = worksheetRows[0].map(normalizeHeader);
  const lrnIdx = findHeaderIndex(firstRowHeaders, ["lrn number", "lrn"]);

  if (lrnIdx === -1) {
    throw new ImportError(
      describeMissingColumns(["LRN Number"], SUBJECT_GRADE_EXPECTED_COLUMNS),
    );
  }

  const subjectTitleIdx = findHeaderIndex(firstRowHeaders, [
    "subject title",
    "subject",
    "subject name",
  ]);
  const q1Idx = findHeaderIndex(firstRowHeaders, ["q1", "quarter 1", "1st quarter"]);
  const q2Idx = findHeaderIndex(firstRowHeaders, ["q2", "quarter 2", "2nd quarter"]);
  const q3Idx = findHeaderIndex(firstRowHeaders, ["q3", "quarter 3", "3rd quarter"]);
  const q4Idx = findHeaderIndex(firstRowHeaders, ["q4", "quarter 4", "4th quarter"]);
  const studentNameIdx = findHeaderIndex(firstRowHeaders, NAME_HEADERS);
  const sexIdx = findHeaderIndex(firstRowHeaders, SEX_HEADERS);
  const readIdentity = (cols) => ({
    name: studentNameIdx === -1 ? "" : toCellValue(cols[studentNameIdx]),
    sex: sexIdx === -1 ? "" : toCellValue(cols[sexIdx]),
  });

  if ([q1Idx, q2Idx, q3Idx, q4Idx].some((index) => index !== -1)) {
    const missingQuarters = [
      [q1Idx, "Q1"],
      [q2Idx, "Q2"],
      [q3Idx, "Q3"],
      [q4Idx, "Q4"],
    ]
      .filter(([index]) => index === -1)
      .map(([, label]) => label);

    if (missingQuarters.length > 0) {
      throw new ImportError(
        describeMissingColumns(missingQuarters, SUBJECT_GRADE_EXPECTED_COLUMNS),
      );
    }

    return mapDataRows(
      worksheetRows,
      1,
      (cols) => ({
        subject_title: subjectTitleIdx === -1 ? "" : toCellValue(cols[subjectTitleIdx]),
        lrn: toLrnCellValue(cols[lrnIdx]),
        ...readIdentity(cols),
        q1: toCellValue(cols[q1Idx]),
        q2: toCellValue(cols[q2Idx]),
        q3: toCellValue(cols[q3Idx]),
        q4: toCellValue(cols[q4Idx]),
      }),
      rowOffset,
    );
  }

  if (worksheetRows.length < 2) {
    throw new ImportError(
      describeMissingColumns(["Q1", "Q2", "Q3", "Q4"], SUBJECT_GRADE_EXPECTED_COLUMNS),
    );
  }

  const secondRowHeaders = worksheetRows[1].map(normalizeHeader);
  const templateQ1Idx = findHeaderIndex(secondRowHeaders, ["q1", "quarter 1", "1st quarter"]);
  const templateQ2Idx = findHeaderIndex(secondRowHeaders, ["q2", "quarter 2", "2nd quarter"]);
  const templateQ3Idx = findHeaderIndex(secondRowHeaders, ["q3", "quarter 3", "3rd quarter"]);
  const templateQ4Idx = findHeaderIndex(secondRowHeaders, ["q4", "quarter 4", "4th quarter"]);

  const missingTemplateQuarters = [
    [templateQ1Idx, "Q1"],
    [templateQ2Idx, "Q2"],
    [templateQ3Idx, "Q3"],
    [templateQ4Idx, "Q4"],
  ]
    .filter(([index]) => index === -1)
    .map(([, label]) => label);

  if (missingTemplateQuarters.length > 0) {
    throw new ImportError(
      describeMissingColumns(missingTemplateQuarters, SUBJECT_GRADE_EXPECTED_COLUMNS),
    );
  }

  const subjectTitleIsHeaderLabel =
    subjectTitleIdx !== -1 &&
    ["subject title", "subject", "subject name"].includes(
      normalizeHeader(worksheetRows[0][subjectTitleIdx]),
    );
  const subjectTitle =
    !subjectTitleIsHeaderLabel && subjectTitleIdx !== -1
      ? toCellValue(worksheetRows[0][subjectTitleIdx])
      : worksheetRows[0]
          .map(toCellValue)
          .find(
            (cell, index) =>
              index !== lrnIdx &&
              index !== studentNameIdx &&
              !SEX_HEADERS.includes(normalizeHeader(cell)) &&
              cell &&
              !["grades", "subject title", "subject", "subject name"].includes(
                normalizeHeader(cell),
              ),
          ) || "";

  return mapDataRows(
    worksheetRows,
    2,
    (cols) => ({
    subject_title:
      subjectTitleIdx !== -1 && !subjectTitle ? toCellValue(cols[subjectTitleIdx]) : subjectTitle,
    lrn: toLrnCellValue(cols[lrnIdx]),
    ...readIdentity(cols),
    q1: toCellValue(cols[templateQ1Idx]),
    q2: toCellValue(cols[templateQ2Idx]),
    q3: toCellValue(cols[templateQ3Idx]),
    q4: toCellValue(cols[templateQ4Idx]),
  }),
    rowOffset,
  );
};

const toDataUrl = (workbook) => {
  const buffer = XLSX.write(workbook, { type: "buffer", bookType: "xlsx" });
  return `data:application/vnd.openxmlformats-officedocument.spreadsheetml.sheet;base64,${buffer.toString("base64")}`;
};

const templateStudentRows = (students = []) =>
  [...students]
    .sort((a, b) => `${a.lname} ${a.fname}`.localeCompare(`${b.lname} ${b.fname}`))
    .map((student) => [
      String(student.lrn_number ?? ""),
      `${student.lname}, ${student.fname}`,
      ({ M: "Male", F: "Female" })[student.sex] ?? "",
    ]);

const STUDENT_TEMPLATE_HEADERS = ["LRN Number", "Student Name", "Gender"];

// Layout must match parseSubjectGradeWorksheetRows: header on row 1, Q1-Q4 on row 2, students from row 3.
const subjectTeacherTemplateRows = ({ subjectName = "Subject Name", students = [] } = {}) => [
  [...STUDENT_TEMPLATE_HEADERS, subjectName, "", "", ""],
  ["", "", "", "Q1", "Q2", "Q3", "Q4"],
  ...templateStudentRows(students).map((row) => [...row, "", "", "", ""]),
];

// Layout must match parseClassAdviserGradeWorksheetRows: subject name over its Q1-Q4 columns, students from row 3.
const adviserGradeTemplateRows = ({ subjects = [], students = [] } = {}) => [
  [...STUDENT_TEMPLATE_HEADERS, ...subjects.flatMap((name) => [name, "", "", ""])],
  ["", "", "", ...subjects.flatMap(() => ["Q1", "Q2", "Q3", "Q4"])],
  ...templateStudentRows(students),
];

const adviserAttendanceTemplateRows = ({ students = [] } = {}) => [
  [
    ...STUDENT_TEMPLATE_HEADERS,
    "Jun",
    "Jul",
    "Aug",
    "Sept",
    "Oct",
    "Nov",
    "Dec",
    "Jan",
    "Feb",
    "Mar",
    "Apr",
    "TOTAL",
  ],
  ...templateStudentRows(students),
];

const toXlsxDataUrl = (sheets) => {
  const workbook = XLSX.utils.book_new();
  for (const [name, rows] of sheets) {
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(rows), name);
  }
  return toDataUrl(workbook);
};

const createSubjectTeacherTemplateDataUrl = (data) =>
  toXlsxDataUrl([["Grades", subjectTeacherTemplateRows(data)]]);

const createClassAdviserTemplateDataUrl = (data) =>
  toXlsxDataUrl([
    ["Grades", adviserGradeTemplateRows(data)],
    ["Attendance", adviserAttendanceTemplateRows(data)],
  ]);

const wantsCsv = (req) => String(req.query.format ?? "").toLowerCase() === "csv";

// Pre-filled templates for a specific class / subject; null means "use the generic template".
const getAdviserTemplateData = async (req) => {
  const classId = parseInt(req.query.clist_id, 10);
  if (!Number.isInteger(classId)) return null;
  return classesService.getClassTemplateData(classId, req.user);
};

const sendPrefilledTemplate = (res, downloadUrl, fileName) =>
  res.status(200).json({ data: { downloadUrl, fileName } });

// Sends the adviser template when it can be built here; returns false when the
// stored generic .xlsx template should be used instead.
const sendBuiltAdviserTemplate = async (req, res, defaultSheet) => {
  const data = await getAdviserTemplateData(req);
  if (wantsCsv(req)) {
    // CSV has no sheets, so each kind is downloaded separately.
    const attendance = String(req.query.sheet ?? defaultSheet).toLowerCase() === "attendance";
    const buildRows = attendance ? adviserAttendanceTemplateRows : adviserGradeTemplateRows;
    sendPrefilledTemplate(
      res,
      toCsvDataUrl(buildRows(data ?? undefined)),
      `ClassAdviser_${attendance ? "Attendance" : "Grades"}_Template.csv`,
    );
    return true;
  }
  if (!data) return false;
  sendPrefilledTemplate(
    res,
    createClassAdviserTemplateDataUrl(data),
    "ClassAdviser_Grades-Attendance_Template.xlsx",
  );
  return true;
};

const getFirstNonEmptyCellAfter = (row, startIndex) => {
  for (let i = startIndex + 1; i < row.length; i += 1) {
    if (String(row[i] ?? "").trim()) {
      return String(row[i]).trim();
    }
  }

  return "";
};

const parseDepEdQuarterKey = (value) => {
  const normalized = String(value ?? "").trim().toLowerCase();

  if (normalized.includes("first quarter")) return "q1";
  if (normalized.includes("second quarter")) return "q2";
  if (normalized.includes("third quarter")) return "q3";
  if (normalized.includes("fourth quarter")) return "q4";

  return null;
};

const parseDepEdGradeSheetRows = (parsedRows) => {
  const quarterRowIndex = parsedRows.findIndex((row) => parseDepEdQuarterKey(row[0]));
  if (quarterRowIndex === -1) {
    return null;
  }

  const quarterKey = parseDepEdQuarterKey(parsedRows[quarterRowIndex][0]);
  const quarterRow = parsedRows[quarterRowIndex];
  const subjectLabelIndex = quarterRow.findIndex((cell) => /^subject:?$/i.test(String(cell ?? "").trim()));
  const subjectTitle = subjectLabelIndex === -1 ? "" : getFirstNonEmptyCellAfter(quarterRow, subjectLabelIndex);

  const learnersHeaderIndex = parsedRows.findIndex((row) =>
    row.some((cell) => /learners'? names/i.test(String(cell ?? "").trim())),
  );
  if (learnersHeaderIndex === -1 || !subjectTitle || !quarterKey) {
    return null;
  }

  const numericHeaderIndex = parsedRows.findIndex(
    (row, index) =>
      index > learnersHeaderIndex &&
      row.filter((cell) => String(cell ?? "").trim()).includes("Grade"),
  );
  if (numericHeaderIndex === -1) {
    return null;
  }

  const numericHeaderRow = parsedRows[numericHeaderIndex];
  const gradeColumnIndexes = numericHeaderRow.reduce((indexes, cell, index) => {
    if (String(cell ?? "").trim().toLowerCase() === "grade") {
      indexes.push(index);
    }
    return indexes;
  }, []);
  const quarterlyGradeIndex = gradeColumnIndexes.at(-1);

  if (quarterlyGradeIndex === undefined) {
    return null;
  }

  const rows = [];

  for (let i = numericHeaderIndex + 1; i < parsedRows.length; i += 1) {
    const row = parsedRows[i];
    const rowNumberCell = String(row[0] ?? "").trim();
    const nameCell = String(row[1] ?? "").trim();

    if (!/^\d+$/.test(rowNumberCell) || !nameCell || /^(male|female)$/i.test(nameCell)) {
      continue;
    }

    const quarterGrade = String(row[quarterlyGradeIndex] ?? "").trim();
    if (!quarterGrade) {
      continue;
    }

    rows.push({
      subject_title: subjectTitle,
      name: nameCell,
      [quarterKey]: quarterGrade,
    });
  }

  return rows.length > 0 ? rows : null;
};

const extractAttendanceDateLabel = (value) => {
  const text = String(value ?? "").trim();
  if (!text) return null;

  const match = text.match(/(?:date\s*:?\s*)?(\d{1,2}\/\d{1,2}\/\d{4}|\d{4}-\d{1,2}-\d{1,2})/i);
  return match ? match[1] : null;
};

const inferGridAttendanceStatus = (cells) => {
  const normalizedCells = cells
    .map((cell) => String(cell ?? "").trim())
    .filter(Boolean);

  if (normalizedCells.length === 0) {
    return null;
  }

  const absentTokens = new Set(['a', 'absent', '0', 'no', 'x']);
  const presentTokens = new Set(['p', 'present', '1', 'yes', 'check', 'checked']);

  const flattenedTokens = normalizedCells
    .flatMap((cell) => cell.toLowerCase().split(/[^a-z0-9]+/))
    .filter(Boolean);

  if (flattenedTokens.some((token) => absentTokens.has(token))) {
    return 'Absent';
  }

  if (
    flattenedTokens.some((token) => presentTokens.has(token)) ||
    normalizedCells.some((cell) => cell.length > 0)
  ) {
    return 'Present';
  }

  return null;
};

const parseDateGridAttendanceRows = (parsedLines) => {
  const previewRows = parsedLines.slice(0, Math.min(parsedLines.length, 4));
  const explicitDateColumns = [];
  let nameColumnIndex = -1;

  previewRows.forEach((row, rowIndex) => {
    row.forEach((cell, columnIndex) => {
      if (nameColumnIndex === -1 && /^name:?$/i.test(String(cell ?? "").trim())) {
        nameColumnIndex = columnIndex;
      }

      const dateLabel = extractAttendanceDateLabel(cell);
      if (dateLabel) {
        explicitDateColumns.push({ columnIndex, rowIndex, dateLabel });
      }
    });
  });

  if (nameColumnIndex === -1 || explicitDateColumns.length === 0) {
    return null;
  }

  const maxColumnCount = parsedLines.reduce((max, row) => Math.max(max, row.length), 0);
  const sortedDateColumns = explicitDateColumns.sort((left, right) => left.columnIndex - right.columnIndex);
  const dateGroups = sortedDateColumns.map((entry, index) => {
    const nextStart = sortedDateColumns[index + 1]?.columnIndex ?? maxColumnCount;
    const columns = [];

    for (let columnIndex = entry.columnIndex; columnIndex < nextStart; columnIndex += 1) {
      columns.push(columnIndex);
    }

    return {
      date: entry.dateLabel,
      columns,
    };
  });

  const headerRowCutoff = Math.max(
    nameColumnIndex >= 0 ? 0 : -1,
    ...explicitDateColumns.map((entry) => entry.rowIndex),
  );
  const rows = [];

  for (let rowIndex = headerRowCutoff + 1; rowIndex < parsedLines.length; rowIndex += 1) {
    const row = parsedLines[rowIndex];
    const rawName = String(row[nameColumnIndex] ?? "").trim();

    if (!rawName || /^name:?$/i.test(rawName) || /^(male|female):?$/i.test(rawName)) {
      continue;
    }

    dateGroups.forEach((group) => {
      const status = inferGridAttendanceStatus(group.columns.map((columnIndex) => row[columnIndex]));
      if (!status) return;

      rows.push({
        name: rawName,
        date: group.date,
        status,
      });
    });
  }

  return rows.length > 0 ? rows : null;
};

const findWorksheetByNames = (workbook, expectedNames) => {
  const normalizedExpectedNames = expectedNames.map(normalizeHeader);
  const sheetName = workbook.SheetNames.find((name) =>
    normalizedExpectedNames.includes(normalizeHeader(name)),
  );

  if (!sheetName) {
    throw new ImportError(
      `Worksheet "${expectedNames[0]}" was not found. Found sheets: ${workbook.SheetNames.join(", ") || "none"}. Rename the sheet to "${expectedNames[0]}" (or use the class adviser template) and upload it again.`,
    );
  }

  return readSheetRows(workbook.Sheets[sheetName]);
};

const CSV_SHEET_LABELS = { grades: "Grades", attendance: "Attendance" };

// A CSV is a single sheet; its headers decide whether it holds grades or attendance.
// Kinds that are not in the file come back as null.
const readCsvSheets = (file, wanted) => {
  const rows = readFirstWorksheetRows(file);
  const kind = detectSheetKind(rows);
  if (!kind || !wanted[kind]) {
    const expected = Object.keys(CSV_SHEET_LABELS)
      .filter((key) => wanted[key])
      .map((key) => CSV_SHEET_LABELS[key])
      .join(" or ");
    throw new ImportError(
      `This CSV does not look like a ${expected} sheet. It needs an "LRN Number" header with ${wanted.grades ? "Q1-Q4" : ""}${wanted.grades && wanted.attendance ? " or " : ""}${wanted.attendance ? "month" : ""} columns. Use the downloaded template and upload it again.`,
    );
  }
  return {
    gradesRows: kind === "grades" ? rows : null,
    attendanceRows: kind === "attendance" ? rows : null,
  };
};

const readWorkbookSheets = (file, { grades = true, attendance = true } = {}) => {
  if (isCsvName(file.originalname)) return readCsvSheets(file, { grades, attendance });

  const workbook = readImportWorkbook(file);

  if (!workbook.SheetNames.length) {
    throw new ImportError(
      "The workbook has no worksheets. Use the class adviser template (Grades and Attendance sheets) and upload it again.",
    );
  }

  return {
    gradesRows: grades ? findWorksheetByNames(workbook, ["Grades", "Grades Template"]) : null,
    attendanceRows: attendance ? findWorksheetByNames(workbook, ["Attendance"]) : null,
  };
};

const normalizeQuarterHeader = (value) => {
  const normalized = normalizeHeader(value);
  if (!normalized) return "";

  if (/^q[1-4]$/.test(normalized)) {
    return normalized;
  }

  const quarterMatch = normalized.match(/([1-4])(st|nd|rd|th)? quarter/);
  if (quarterMatch) {
    return `q${quarterMatch[1]}`;
  }

  return normalized;
};

const MONTH_HEADER_TO_ENUM = {
  jun: "Jun",
  july: "Jul",
  jul: "Jul",
  aug: "Aug",
  sept: "Sept",
  sep: "Sept",
  september: "Sept",
  oct: "Oct",
  october: "Oct",
  nov: "Nov",
  november: "Nov",
  dec: "Dec",
  december: "Dec",
  jan: "Jan",
  january: "Jan",
  feb: "Feb",
  february: "Feb",
  mar: "Mar",
  march: "Mar",
  apr: "Apr",
  april: "Apr",
};

// Looks for the header only from startRow (1-based) down; rows above are ignored.
const extractWorksheetHeaderRow = (
  worksheetRows,
  requiredHeaderAlias,
  sheetLabel,
  expectedColumns,
  startRow,
) => {
  const headerRowIndex = worksheetRows.findIndex(
    (row, index) =>
      index >= startRow - 1 &&
      row.some((cell) => normalizeHeader(cell) === requiredHeaderAlias),
  );

  if (headerRowIndex === -1) {
    throw new ImportError(
      `The ${sheetLabel} sheet has no "LRN Number" column header from row ${startRow}. Put the header row on row ${startRow} or below. ${describeMissingColumns(["LRN Number"], expectedColumns)}`,
    );
  }

  return {
    headerRowIndex,
    headers: worksheetRows[headerRowIndex].map((cell) => String(cell ?? "").trim()),
  };
};

const GRADE_SHEET_EXPECTED_COLUMNS = [
  "LRN Number",
  "Student Name (optional)",
  "Subject title columns with Q1, Q2, Q3, Q4 beneath each",
];
const ATTENDANCE_SHEET_EXPECTED_COLUMNS = [
  "LRN Number",
  "Jun",
  "Jul",
  "Aug",
  "Sept",
  "Oct",
  "Nov",
  "Dec",
  "Jan",
  "Feb",
  "Mar",
];

const parseClassAdviserGradeWorksheetRows = (worksheetRows) => {
  if (!worksheetRows.length || worksheetRows.every(isBlankRow)) {
    throw new ImportError(
      "The Grades sheet is empty. Fill in the template (LRN Number, subject columns, Q1-Q4) and upload it again.",
    );
  }

  const { headerRowIndex, headers } = extractWorksheetHeaderRow(
    worksheetRows,
    "lrn number",
    "Grades",
    GRADE_SHEET_EXPECTED_COLUMNS,
    GRADES_START_ROW,
  );
  const secondaryHeaders = worksheetRows[headerRowIndex + 1] ?? [];
  const normalizedHeaders = headers.map(normalizeHeader);
  const lrnIdx = normalizedHeaders.indexOf("lrn number");
  const studentNameIdx = findHeaderIndex(normalizedHeaders, NAME_HEADERS);
  const sexIdx = findHeaderIndex(normalizedHeaders, SEX_HEADERS);

  const subjectColumns = [];

  let currentSubjectTitle = "";

  headers.forEach((header, index) => {
    if (index === lrnIdx || index === studentNameIdx || index === sexIdx) {
      return;
    }

    const rawSubjectTitle = String(header ?? "").trim();
    const subjectTitle = rawSubjectTitle || currentSubjectTitle;
    const normalizedSubjectTitle = normalizeHeader(subjectTitle);
    const quarterKey = normalizeQuarterHeader(secondaryHeaders[index] || headers[index]);

    if (rawSubjectTitle) {
      currentSubjectTitle = rawSubjectTitle;
    }

    if (!subjectTitle || ["grades", "grade"].includes(normalizedSubjectTitle)) {
      return;
    }

    if (!["q1", "q2", "q3", "q4"].includes(quarterKey)) {
      return;
    }

    if (/^\(replace this text with subject name/i.test(subjectTitle)) {
      return;
    }

    let subjectEntry = subjectColumns.find(
      (entry) => normalizeSubjectTitle(entry.subjectTitle) === normalizeSubjectTitle(subjectTitle),
    );

    if (!subjectEntry) {
      subjectEntry = {
        subjectTitle,
        quarters: {},
      };
      subjectColumns.push(subjectEntry);
    }

    subjectEntry.quarters[quarterKey] = index;
  });

  if (subjectColumns.length === 0) {
    throw new ImportError(
      `The Grades sheet has no subject columns. Put the subject name in the header row and Q1, Q2, Q3, Q4 in the row beneath it. ${describeMissingColumns(["subject title with Q1-Q4"], GRADE_SHEET_EXPECTED_COLUMNS)}`,
    );
  }

  const rows = [];

  for (let index = headerRowIndex + 2; index < worksheetRows.length; index += 1) {
    const cols = worksheetRows[index];
    const lrn = toLrnCellValue(cols[lrnIdx]);
    const name = studentNameIdx === -1 ? "" : toCellValue(cols[studentNameIdx]);
    const hasGradeValue = subjectColumns.some(({ quarters }) =>
      Object.values(quarters).some((columnIndex) => toCellValue(cols[columnIndex])),
    );
    if (!lrn && !name && !hasGradeValue) continue;

    subjectColumns.forEach(({ subjectTitle, quarters }) => {
      // A subject with no grade values in this row means "no change" for that subject.
      const hasSubjectGrade = Object.values(quarters).some((columnIndex) =>
        toCellValue(cols[columnIndex]),
      );
      if (!hasSubjectGrade) return;
      rows.push({
        rowNumber: index + 1,
        headerRow: headerRowIndex + 1,
        sheet: "Grades",
        subject_title: subjectTitle,
        lrn,
        name,
        sex: sexIdx === -1 ? "" : toCellValue(cols[sexIdx]),
        q1: quarters.q1 === undefined ? "" : toCellValue(cols[quarters.q1]),
        q2: quarters.q2 === undefined ? "" : toCellValue(cols[quarters.q2]),
        q3: quarters.q3 === undefined ? "" : toCellValue(cols[quarters.q3]),
        q4: quarters.q4 === undefined ? "" : toCellValue(cols[quarters.q4]),
      });
    });
  }

  return rows;
};

const ATTENDANCE_LABEL_ROW_PATTERN = /school days|total|days|month|present|absent/i;

const parseClassAdviserAttendanceWorksheetRows = (worksheetRows) => {
  if (!worksheetRows.length || worksheetRows.every(isBlankRow)) {
    throw new ImportError(
      "The Attendance sheet is empty. Fill in the template (LRN Number and the monthly absences) and upload it again.",
    );
  }

  const { headerRowIndex, headers } = extractWorksheetHeaderRow(
    worksheetRows,
    "lrn number",
    "Attendance",
    ATTENDANCE_SHEET_EXPECTED_COLUMNS,
    ATTENDANCE_START_ROW,
  );
  const secondaryHeaders = worksheetRows[headerRowIndex + 1] ?? [];
  const normalizedHeaders = headers.map(normalizeHeader);
  const lrnIdx = normalizedHeaders.indexOf("lrn number");
  const studentNameIdx = findHeaderIndex(normalizedHeaders, NAME_HEADERS);
  const sexIdx = findHeaderIndex(normalizedHeaders, SEX_HEADERS);

  const monthIndexes = headers.reduce((indexes, _header, index) => {
    const monthKey =
      MONTH_HEADER_TO_ENUM[normalizeHeader(secondaryHeaders[index])] ??
      MONTH_HEADER_TO_ENUM[normalizeHeader(headers[index])];
    if (monthKey) {
      indexes[monthKey] = index;
    }
    return indexes;
  }, {});

  if (Object.keys(monthIndexes).length === 0) {
    throw new ImportError(
      `The Attendance sheet has no month columns. ${describeMissingColumns(["month columns (Jun to Mar)"], ATTENDANCE_SHEET_EXPECTED_COLUMNS)}`,
    );
  }

  const rows = [];

  for (let index = headerRowIndex + 1; index < worksheetRows.length; index += 1) {
    const cols = worksheetRows[index];
    if (isBlankRow(cols)) continue;

    const lrn = toLrnCellValue(cols[lrnIdx]);
    const absences = Object.entries(monthIndexes).reduce((result, [month, columnIndex]) => {
      const value = toCellValue(cols[columnIndex]);
      if (value !== "") {
        result[month] = value;
      }
      return result;
    }, {});

    // Sub-header, "number of school days" and total rows are not students.
    if (lrn && !isNumericIdentifier(lrn) && ATTENDANCE_LABEL_ROW_PATTERN.test(lrn)) continue;
    if (!lrn && Object.keys(absences).length === 0) continue;

    rows.push({
      rowNumber: index + 1,
      sheet: "Attendance",
      lrn,
      name: studentNameIdx === -1 ? "" : toCellValue(cols[studentNameIdx]),
      sex: sexIdx === -1 ? "" : toCellValue(cols[sexIdx]),
      absences,
    });
  }

  return rows;
};

const UNREADABLE_FILE_MESSAGE =
  "The file is corrupt or not a valid .xlsx or .csv file. Open it in Excel, save it again and upload it.";

const checkUpload = (req, res) => {
  if (!req.file) {
    fileError(res, "No file uploaded. Choose an .xlsx or .csv file and upload it in the 'file' field.");
    return false;
  }

  const extensionError = getUploadExtensionError(req.file.originalname);
  if (extensionError) {
    fileError(res, extensionError);
    return false;
  }
  return true;
};

// Runs a parser; on failure sends the 400 response and returns null.
const runParser = (res, parse, fallbackMessage) => {
  try {
    return parse();
  } catch (error) {
    if (!sendImportError(error, res)) {
      fileError(res, fallbackMessage);
    }
    return null;
  }
};

const CLASS_STUDENT_COLUMNS = [
  "LRN Number",
  "First Name",
  "Last Name",
  "Sex",
  "School Year Start (optional)",
  "School Year End (optional)",
];

const parseClassStudentRows = (worksheetRows) => {
  const headerRowIndex = worksheetRows.findIndex((cols) => !isBlankRow(cols));
  if (headerRowIndex === -1) {
    throw new ImportError(
      "The workbook is empty. Add the header row and at least one student, then upload it again.",
    );
  }

  const headers = worksheetRows[headerRowIndex].map(normalizeHeader);
  const columns = {
    "LRN Number": headers.indexOf("lrn number"),
    "First Name": headers.indexOf("first name"),
    "Last Name": headers.indexOf("last name"),
    Sex: headers.indexOf("sex"),
  };
  const sYearStartIdx = headers.indexOf("school year start");
  const sYearEndIdx = headers.indexOf("school year end");

  const missing = Object.keys(columns).filter((name) => columns[name] === -1);
  if (missing.length > 0) {
    throw new ImportError(describeMissingColumns(missing, CLASS_STUDENT_COLUMNS));
  }

  return mapDataRows(worksheetRows, headerRowIndex + 1, (cols) => ({
    lrn: toLrnCellValue(cols[columns["LRN Number"]]),
    fname: toCellValue(cols[columns["First Name"]]),
    lname: toCellValue(cols[columns["Last Name"]]),
    sex: toCellValue(cols[columns.Sex]),
    syear_start: sYearStartIdx === -1 ? "" : toCellValue(cols[sYearStartIdx]),
    syear_end: sYearEndIdx === -1 ? "" : toCellValue(cols[sYearEndIdx]),
  }));
};

const classesController = {
  async getAllClasses(req, res, next) {
    try {
      const { page = 1, limit = 10, school_year, grade_level } = req.query;
      const result = await classesService.getAllClasses({
        page,
        limit,
        school_year,
        grade_level,
        user: req.user,
      });

      res.status(200).json({
        data: result.classes,
        pagination: result.pagination,
      });
    } catch (error) {
      next(error);
    }
  },

  async getTeacherClasses(req, res, next) {
    try {
      const teacherId = req.user.user_id;
      const classes = await classesService.getTeacherClasses(teacherId);
      res.status(200).json({ data: classes });
    } catch (error) {
      next(error);
    }
  },

  async getTeacherSubjects(req, res, next) {
    try {
      const teacherId = req.user.user_id;
      const subjects = await classesService.getTeacherSubjects(teacherId);
      res.status(200).json({ data: subjects });
    } catch (error) {
      next(error);
    }
  },

  async getAllSections(req, res, next) {
    try {
      const gl_id =
        req.query.gl_id !== undefined ? parseInt(req.query.gl_id) : undefined;
      const sections = await classesService.getAllSections({ gl_id });
      res.status(200).json({ data: sections });
    } catch (error) {
      next(error);
    }
  },

  async getAllGradeLevels(req, res, next) {
    try {
      const gradeLevels = await classesService.getAllGradeLevels();
      res.status(200).json({ data: gradeLevels });
    } catch (error) {
      next(error);
    }
  },

  async createSection(req, res, next) {
    try {
      const { gl_id, section_name } = req.body;
      const section = await classesService.createSection({ gl_id, section_name });
      res.status(201).json({
        message: "Section created successfully",
        data: section,
      });
    } catch (error) {
      if (error.status) {
        return res.status(error.status).json({ message: error.message });
      }
      if (error.code === "P2002") {
        return res
          .status(409)
          .json({ message: "Section name already exists in this grade level" });
      }
      next(error);
    }
  },

  async deleteSection(req, res, next) {
    try {
      const { id } = req.params;
      await classesService.deleteSection(parseInt(id));
      res.status(200).json({
        message: "Section deleted successfully",
      });
    } catch (error) {
      if (error.message === "Section not found") {
        return res.status(404).json({ message: error.message });
      }
      if (error.message.includes("is currently assigned to a class")) {
        return res.status(400).json({ message: error.message });
      }
      next(error);
    }
  },

  async getClassById(req, res, next) {
    try {
      const { id } = req.params;
      const classData = await classesService.getClassById(parseInt(id), req.user);

      res.status(200).json({
        data: classData,
      });
    } catch (error) {
      if (error.message === "Class not found") {
        return res.status(404).json({ message: error.message });
      }
      next(error);
    }
  },

  async createClass(req, res, next) {
    try {
      const classData = { ...req.body, created_by: req.user.user_id };
      const newClass = await classesService.createClass(classData);

      res.status(201).json({
        message: "Class created successfully",
        data: newClass,
      });
    } catch (error) {
      if (error.status) {
        return res.status(error.status).json({ message: error.message });
      }
      if (error.message === "Class adviser is required") {
        return res.status(400).json({ message: error.message });
      }
      if (error.message === "Grade level not found") {
        return res.status(404).json({ message: error.message });
      }
      if (error.message === "Section not found") {
        return res.status(404).json({ message: error.message });
      }
      if (error.message === "Adviser not found") {
        return res.status(404).json({ message: error.message });
      }
      if (
        error.message ===
        "Adviser is already assigned to a class in this school year"
      ) {
        return res.status(409).json({ message: error.message });
      }
      if (
        error.message ===
        "A class with this grade level and section already exists for this school year"
      ) {
        return res.status(409).json({ message: error.message });
      }
      if (error.code === "P2011") {
        return res.status(400).json({ message: "Class adviser is required" });
      }
      next(error);
    }
  },

  async updateClass(req, res, next) {
    try {
      const { id } = req.params;
      const updateData = req.body;

      const updatedClass = await classesService.updateClass(
        parseInt(id),
        updateData,
      );

      res.status(200).json({
        message: "Class updated successfully",
        data: updatedClass,
      });
    } catch (error) {
      if (error.status) {
        return res.status(error.status).json({ message: error.message });
      }
      if (
        error.message === "Class not found" ||
        error.message === "Grade level not found" ||
        error.message === "Section not found" ||
        error.message === "Adviser not found"
      ) {
        return res.status(404).json({ message: error.message });
      }
      if (
        error.message ===
          "Adviser is already assigned to a class in this school year" ||
        error.message ===
          "A class with this grade level and section already exists for this school year"
      ) {
        return res.status(409).json({ message: error.message });
      }
      next(error);
    }
  },

  async uploadClassSchedule(req, res, next) {
    try {
      const { id } = req.params;

      if (!req.file) {
        return res.status(400).json({ message: "No file uploaded" });
      }

      await classesService.authorizeClassAdviser(parseInt(id), req.user);

      const updatedClass = await classesService.uploadClassSchedule(
        parseInt(id),
        req.file,
      );

      res.status(200).json({
        message: "Class schedule uploaded successfully",
        data: updatedClass,
      });
    } catch (error) {
      if (error.status) {
        return res.status(error.status).json({ message: error.message });
      }
      if (error.message === "Class not found") {
        return res.status(404).json({ message: error.message });
      }
      next(error);
    }
  },

  async deleteClass(req, res, next) {
    try {
      const { id } = req.params;
      await classesService.deleteClass(parseInt(id));

      res.status(200).json({
        message: "Class deleted successfully",
      });
    } catch (error) {
      if (error.message === "Class not found") {
        return res.status(404).json({ message: error.message });
      }
      next(error);
    }
  },

  async addSubjectToClass(req, res, next) {
    try {
      const { id } = req.params;
      const subjectData = req.body;

      const subject = await classesService.addSubjectToClass(
        parseInt(id),
        subjectData,
      );

      res.status(201).json({
        message: "Subject added to class successfully",
        data: subject,
      });
    } catch (error) {
      if (error.status) {
        return res.status(error.status).json({ message: error.message });
      }
      if (error.message === "Class not found") {
        return res.status(404).json({ message: error.message });
      }
      if (error.message === "Teacher not found") {
        return res.status(404).json({ message: error.message });
      }
      next(error);
    }
  },

  async getAvailableSubjectsForClass(req, res, next) {
    try {
      const data = await classesService.getAvailableSubjectsForClass(
        parseInt(req.params.id),
      );
      res.status(200).json({ data });
    } catch (error) {
      if (error.message === "Class not found") {
        return res.status(404).json({ message: error.message });
      }
      next(error);
    }
  },

  async removeSubjectFromClass(req, res, next) {
    try {
      await classesService.removeSubjectFromClass(
        parseInt(req.params.id),
        parseInt(req.params.srecordId),
      );
      res.status(200).json({ message: "Subject removed from class successfully" });
    } catch (error) {
      if (error.message === "Subject not found in this class") {
        return res.status(404).json({ message: error.message });
      }
      next(error);
    }
  },

  async getClassSubjects(req, res, next) {
    try {
      const { id } = req.params;
      const subjects = await classesService.getClassSubjects(parseInt(id));

      res.status(200).json({
        data: subjects,
      });
    } catch (error) {
      if (error.message === "Class not found") {
        return res.status(404).json({ message: error.message });
      }
      next(error);
    }
  },

  async assignTeacherToSubject(req, res, next) {
    try {
      const { subjectId } = req.params;
      const { teacher_id } = req.body;

      const subject = await classesService.assignTeacherToSubject(
        parseInt(subjectId),
        parseInt(teacher_id),
      );

      res.status(200).json({
        message: "Teacher assigned to subject successfully",
        data: subject,
      });
    } catch (error) {
      if (error.status) {
        return res.status(error.status).json({ message: error.message });
      }
      if (
        error.message === "Subject record not found" ||
        error.message === "Teacher not found"
      ) {
        return res.status(404).json({ message: error.message });
      }
      next(error);
    }
  },

  async addStudentToClass(req, res, next) {
    try {
      const { id } = req.params;
      await classesService.authorizeClassAdviser(parseInt(id), req.user);
      const student = await classesService.addStudentToClass(
        parseInt(id),
        req.body,
      );

      res.status(201).json({
        message: "Student added to class successfully",
        data: student,
      });
    } catch (error) {
      if (error.status) {
        return res.status(error.status).json({ message: error.message });
      }
      if (error.message === "Class not found") {
        return res.status(404).json({ message: error.message });
      }
      if (error.message === "Student not found") {
        return res.status(404).json({ message: error.message });
      }
      if (
        error.message === "First name, last name, and LRN are required" ||
        error.message === "Student grade level does not match this class"
      ) {
        return res.status(400).json({ message: error.message });
      }
      next(error);
    }
  },

  async removeStudentFromClass(req, res, next) {
    try {
      const { id, studentId } = req.params;
      await classesService.authorizeClassAdviser(parseInt(id), req.user);
      await classesService.removeStudentFromClass(
        parseInt(id),
        parseInt(studentId),
      );

      res.status(200).json({
        message: "Student removed from class successfully",
      });
    } catch (error) {
      if (error.status) {
        return res.status(error.status).json({ message: error.message });
      }
      if (
        error.message === "Class not found" ||
        error.message === "Student not found"
      ) {
        return res.status(404).json({ message: error.message });
      }
      if (error.message === "Student is not enrolled in this class") {
        return res.status(400).json({ message: error.message });
      }
      next(error);
    }
  },

  async addStudentToSubject(req, res, next) {
    try {
      const { subjectId, studentId } = req.params;
      await classesService.authorizeSubjectRoster(parseInt(subjectId), req.user);
      const enrollment = await classesService.addStudentToSubject(
        parseInt(subjectId),
        parseInt(studentId),
      );

      res.status(201).json({
        message: "Student added to subject successfully",
        data: enrollment,
      });
    } catch (error) {
      if (error.status) {
        return res.status(error.status).json({ message: error.message });
      }
      if (
        error.message === "Subject record not found" ||
        error.message === "Student not found"
      ) {
        return res.status(404).json({ message: error.message });
      }
      if (
        error.message ===
        "Student must belong to the class before joining this subject"
      ) {
        return res.status(400).json({ message: error.message });
      }
      next(error);
    }
  },

  async removeStudentFromSubject(req, res, next) {
    try {
      const { subjectId, studentId } = req.params;
      await classesService.authorizeSubjectRoster(parseInt(subjectId), req.user);
      await classesService.removeStudentFromSubject(
        parseInt(subjectId),
        parseInt(studentId),
      );

      res.status(200).json({
        message: "Student removed from subject successfully",
      });
    } catch (error) {
      if (error.status) {
        return res.status(error.status).json({ message: error.message });
      }
      if (
        error.message === "Subject record not found" ||
        error.message === "Student not found"
      ) {
        return res.status(404).json({ message: error.message });
      }
      if (error.message === "Student is not enrolled in this subject") {
        return res.status(400).json({ message: error.message });
      }
      next(error);
    }
  },

  async getAllSubjects(req, res, next) {
    try {
      const { page = 1, limit = 10 } = req.query;
      const result = await classesService.getAllSubjects({
        page,
        limit,
      });

      res.status(200).json({
        data: result.subjects,
        pagination: result.pagination,
      });
    } catch (error) {
      next(error);
    }
  },

  async updateStudentGrades(req, res, next) {
    try {
      const { subjectId, studentId } = req.params;
      const { q1_grade, q2_grade, q3_grade, q4_grade, reason } = req.body ?? {};

      const grades = await classesService.updateStudentGrades({
        q1_grade,
        q2_grade,
        q3_grade,
        q4_grade,
        reason,
        subject_id: parseInt(subjectId, 10),
        student_id: parseInt(studentId, 10),
        changed_by: req.user?.user_id,
        user: req.user,
      });

      res.status(200).json({
        message: "Grades updated successfully",
        data: grades,
      });
    } catch (error) {
      if (
        error.message === "Subject record not found" ||
        error.message === "Student not found" ||
        error.message === "Student is not enrolled in this subject"
      ) {
        return res.status(404).json({ message: error.message });
      }
      if (/^Q[1-4] grade must be between 0 and 100$/.test(error.message)) {
        return res.status(400).json({ message: error.message });
      }
      next(error);
    }
  },

  async getGradeHistory(req, res, next) {
    try {
      const { subjectId, studentId } = req.params;
      const history = await classesService.getGradeHistory(
        parseInt(subjectId, 10),
        parseInt(studentId, 10),
        req.user,
      );

      res.status(200).json({
        data: history.map(({ user, ...entry }) => ({
          ...entry,
          changed_by_user: user
            ? { fname: user.fname, lname: user.lname }
            : null,
        })),
      });
    } catch (error) {
      next(error);
    }
  },

  async exportAllQuartersGrades(req, res, next) {
    try {
      const { id } = req.params;
      await classesService.authorizeClassAdviser(parseInt(id, 10), req.user);
      const exportedFile = await classesService.exportAllQuartersGrades(parseInt(id, 10));

      res.setHeader("Content-Type", exportedFile.contentType);
      res.setHeader("Content-Disposition", `attachment; filename="${exportedFile.fileName}"`);
      return res.send(exportedFile.buffer);
    } catch (error) {
      if (error.status) {
        return res.status(error.status).json({ message: error.message });
      }
      if (error.message === "Class not found") {
        return res.status(404).json({ message: error.message });
      }
      next(error);
    }
  },

  async updateAttendance(req, res, next) {
    try {
      const { studentId } = req.params;
      const { school_days, days_present, days_absent, month } = req.body;
      const attendanceData = {
        month,
        school_days: Number(school_days),
        days_present: Number(days_present),
        days_absent: Number(days_absent),
        student_id: parseInt(studentId, 10),
      };
      const invalidCount = ["school_days", "days_present", "days_absent"].find(
        (key) => !Number.isInteger(attendanceData[key]) || attendanceData[key] < 0,
      );
      if (invalidCount) {
        return res
          .status(400)
          .json({ message: `${invalidCount} must be a whole number of 0 or more` });
      }

      const attendance = await classesService.updateAttendance(attendanceData, req.user);

      res.status(200).json({
        message: "Attendance updated successfully",
        data: attendance,
      });
    } catch (error) {
      if (error.message === "Student not found") {
        return res.status(404).json({ message: error.message });
      }
      if (
        error.message ===
        "Days present and days absent cannot exceed total school days"
      ) {
        return res.status(422).json({ message: error.message });
      }
      next(error);
    }
  },

  async importSubjectGrades(req, res, next) {
    try {
      const subjectId = parseInt(req.params.id, 10); // subjectId
      await classesService.authorizeSubjectImport(subjectId, req.user);

      if (!checkUpload(req, res)) return;

      const rows = runParser(
        res,
        () => parseSubjectGradeWorksheetRows(readFirstWorksheetRows(req.file)),
        UNREADABLE_FILE_MESSAGE,
      );
      if (!rows) return;

      const results = await classesService.importGrades(subjectId, rows, req.user?.user_id);
      res.status(200).json(
        buildImportBody({
          counts: results.counts,
          failures: results.failures,
          warnings: results.warnings,
          extra: { data: results.records },
        }),
      );
    } catch (error) {
      if (sendImportError(error, res)) return;
      next(error);
    }
  },

  async importClassGrades(req, res, next) {
    try {
      const classId = parseInt(req.params.id, 10);
      await classesService.authorizeClassGradeImport(classId, req.user);

      if (!checkUpload(req, res)) return;

      const rows = runParser(
        res,
        () => {
          const { gradesRows } = readWorkbookSheets(req.file, { attendance: false });
          return parseClassAdviserGradeWorksheetRows(gradesRows);
        },
        UNREADABLE_FILE_MESSAGE,
      );
      if (!rows) return;

      const results = await classesService.importClassGrades(classId, rows, req.user?.user_id);
      res.status(200).json(
        buildImportBody({
          counts: results.counts,
          failures: results.failures,
          warnings: results.warnings,
          extra: { data: results.records },
        }),
      );
    } catch (error) {
      if (sendImportError(error, res)) return;
      next(error);
    }
  },

  async downloadGradeSheetTemplate(req, res, next) {
    try {
      if (await sendBuiltAdviserTemplate(req, res, "grades")) return;
      const bucket =
        process.env.SUPABASE_BUCKET_TEMPLATES ||
        process.env.SUPABASE_BUCKET_TEACHER ||
        "teacher-files";
      const filePath =
        process.env.SUPABASE_ADVISER_TEMPLATE_PATH ||
        "class-adviser/ClassAdviser_Grades-Attendance_Template.xlsx";
      const fallbackFileName = "ClassAdviser_Grades-Attendance_Template.xlsx";

      try {
        const downloadUrl = await createSignedUrlForPath(bucket, filePath, 60 * 10);
        const fileName = filePath.split("/").pop() || fallbackFileName;

        return res.status(200).json({
          data: {
            downloadUrl,
            fileName,
          },
        });
      } catch (_) {
        return res.status(200).json({
          data: {
            downloadUrl: createClassAdviserTemplateDataUrl(),
            fileName: fallbackFileName,
          },
        });
      }
    } catch (error) {
      if (sendImportError(error, res)) return;
      next(error);
    }
  },

  async downloadSubjectGradeSheetTemplate(req, res, next) {
    try {
      const srecordId = parseInt(req.query.srecord_id, 10);
      const data = Number.isInteger(srecordId)
        ? await classesService.getSubjectTemplateData(srecordId, req.user)
        : null;
      if (wantsCsv(req)) {
        return sendPrefilledTemplate(
          res,
          toCsvDataUrl(subjectTeacherTemplateRows(data ?? undefined)),
          "SubjectTeacher_Grades_Template.csv",
        );
      }
      if (data) {
        return sendPrefilledTemplate(
          res,
          createSubjectTeacherTemplateDataUrl(data),
          "SubjectTeacher_Grades-Attendance_Template.xlsx",
        );
      }
      const bucket =
        process.env.SUPABASE_BUCKET_TEMPLATES ||
        process.env.SUPABASE_BUCKET_TEACHER ||
        "teacher-files";
      const filePath =
        process.env.SUPABASE_SUBJECT_TEACHER_TEMPLATE_PATH ||
        "subject-teacher/SubjectTeacher_Grades-Attendance_Template.xlsx";
      const fallbackFileName = "SubjectTeacher_Grades-Attendance_Template.xlsx";

      try {
        const downloadUrl = await createSignedUrlForPath(bucket, filePath, 60 * 10);
        const fileName = filePath.split("/").pop() || fallbackFileName;

        return res.status(200).json({
          data: {
            downloadUrl,
            fileName,
          },
        });
      } catch (_) {
        return res.status(200).json({
          data: {
            downloadUrl: createSubjectTeacherTemplateDataUrl(),
            fileName: fallbackFileName,
          },
        });
      }
    } catch (error) {
      if (sendImportError(error, res)) return;
      next(error);
    }
  },

  async downloadAttendanceTemplate(req, res, next) {
    try {
      if (await sendBuiltAdviserTemplate(req, res, "attendance")) return;
      const bucket =
        process.env.SUPABASE_BUCKET_TEMPLATES ||
        process.env.SUPABASE_BUCKET_TEACHER ||
        "teacher-files";
      const filePath =
        process.env.SUPABASE_ADVISER_TEMPLATE_PATH ||
        "class-adviser/ClassAdviser_Grades-Attendance_Template.xlsx";
      const fallbackFileName = "ClassAdviser_Grades-Attendance_Template.xlsx";

      try {
        const downloadUrl = await createSignedUrlForPath(bucket, filePath, 60 * 10);
        const fileName = filePath.split("/").pop() || fallbackFileName;

        return res.status(200).json({
          data: {
            downloadUrl,
            fileName,
          },
        });
      } catch (_) {
        return res.status(200).json({
          data: {
            downloadUrl: createClassAdviserTemplateDataUrl(),
            fileName: fallbackFileName,
          },
        });
      }
    } catch (error) {
      if (sendImportError(error, res)) return;
      next(error);
    }
  },

  async importClassWorkbook(req, res, next) {
    try {
      const classId = parseInt(req.params.id, 10);
      await classesService.authorizeClassGradeImport(classId, req.user);

      if (!checkUpload(req, res)) return;

      const parsed = runParser(
        res,
        () => {
          const { gradesRows, attendanceRows } = readWorkbookSheets(req.file);
          return {
            gradeRows: gradesRows && parseClassAdviserGradeWorksheetRows(gradesRows),
            attendanceImportRows:
              attendanceRows && parseClassAdviserAttendanceWorksheetRows(attendanceRows),
          };
        },
        UNREADABLE_FILE_MESSAGE,
      );
      if (!parsed) return;

      let results;
      if (!parsed.attendanceImportRows) {
        const grades = await classesService.importClassGrades(classId, parsed.gradeRows, req.user?.user_id);
        results = { ...grades, gradeRecords: grades.records, attendanceRecords: [] };
      } else if (!parsed.gradeRows) {
        const attendance = await classesService.importAttendance(parsed.attendanceImportRows, classId);
        results = { ...attendance, gradeRecords: [], attendanceRecords: attendance.records };
      } else {
        results = await classesService.importClassWorkbook(
          classId,
          parsed.gradeRows,
          parsed.attendanceImportRows,
          req.user?.user_id,
        );
      }

      return res.status(200).json(
        buildImportBody({
          counts: results.counts,
          failures: results.failures,
          warnings: results.warnings,
          extra: {
            data: {
              grades: results.gradeRecords,
              attendance: results.attendanceRecords,
            },
          },
        }),
      );
    } catch (error) {
      if (sendImportError(error, res)) return;
      next(error);
    }
  },

  async importAttendance(req, res, next) {
    try {
      const classId = parseInt(req.params.id, 10);
      if (!Number.isInteger(classId)) {
        return fileError(
          res,
          "Attendance can only be imported into a class. Open the class and upload the file from there.",
        );
      }
      await classesService.authorizeClassGradeImport(classId, req.user);

      if (!checkUpload(req, res)) return;

      const rows = runParser(
        res,
        () => {
          const { attendanceRows } = readWorkbookSheets(req.file, { grades: false });
          return parseClassAdviserAttendanceWorksheetRows(attendanceRows);
        },
        UNREADABLE_FILE_MESSAGE,
      );
      if (!rows) return;

      const results = await classesService.importAttendance(rows, classId);
      res.status(200).json(
        buildImportBody({
          counts: results.counts,
          failures: results.failures,
          warnings: results.warnings,
          extra: { data: results.records },
        }),
      );
    } catch (error) {
      if (sendImportError(error, res)) return;
      next(error);
    }
  },

  async importStudents(req, res, next) {
    try {
      const classId = parseInt(req.params.id, 10);
      await classesService.authorizeClassImport(classId, req.user);

      if (!checkUpload(req, res)) return;

      const rows = runParser(
        res,
        () => parseClassStudentRows(readFirstWorksheetRows(req.file)),
        UNREADABLE_FILE_MESSAGE,
      );
      if (!rows) return;

      const results = await classesService.importStudents(classId, rows);
      res.status(200).json(
        buildImportBody({
          counts: results.counts,
          failures: results.failures,
          warnings: results.warnings,
          extra: { data: results.students },
        }),
      );
    } catch (error) {
      if (sendImportError(error, res)) return;
      next(error);
    }
  },
};

module.exports = classesController;
