const studentsService = require("../services/students.service");
const XLSX = require("xlsx");
const {
  getUploadExtensionError,
  readImportWorkbook,
  readSheetRows,
  toCsvDataUrl,
  resolveStudentColumns,
} = require("../utils/importValidation");
const { toTitleCaseName } = require("../utils/titleCase");
const {
  buildImportBody,
  sendImportError,
  fileError,
  describeMissingColumns,
} = require("../utils/importResult");
const { createSignedUrlForPath } = require("../utils/supabaseStorage");

const normalizeHeader = (value) =>
  String(value ?? "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");

const toCellValue = (value) => String(value ?? "").trim();

const STUDENT_TEMPLATE_ROWS = [
  [
    "First Name",
    "Last Name",
    "Sex",
    "LRN Number",
    "Grade Level",
    "School Year Start",
    "School Year End",
  ],
];

const toXlsxDataUrl = (rows, sheetName) => {
  const workbook = XLSX.utils.book_new();
  // aoa_to_sheet stores strings as text cells, so a name can never run as a formula.
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(rows), sheetName);

  const buffer = XLSX.write(workbook, { type: "buffer", bookType: "xlsx" });
  return `data:application/vnd.openxmlformats-officedocument.spreadsheetml.sheet;base64,${buffer.toString("base64")}`;
};

const SEX_LABELS = { M: "Male", F: "Female" };

// Same columns as the web table (class view when classView), plus Sex so the file can be re-imported.
// Names are "Last, First" so the importer can split them again.
const studentExportRows = (students, classView) => {
  const columns = [
    ["LRN", (s) => String(s.lrn_number)],
    ["Student Name", (s) => `${toTitleCaseName(s.lname)}, ${toTitleCaseName(s.fname)}`],
    !classView && [
      "Grade - Section",
      (s) => [s.grade_level?.grade_level ?? "Unknown", s.section_name].filter(Boolean).join(" - "),
    ],
    ["School Year", (s) => `${s.syear_start}\u2013${s.syear_end}`],
    !classView && ["Status", (s) => s.status],
    ["Sex", (s) => SEX_LABELS[s.sex] ?? ""],
  ].filter(Boolean);
  return [columns.map(([header]) => header), ...students.map((s) => columns.map(([, value]) => value(s)))];
};

// shortcut: one unpaged query, enough for one school; stream or batch beyond this.
const EXPORT_LIMIT = 100000;

const studentsController = {
  /** GET /students/export: every student matching the table filters, all pages. */
  async exportStudents(req, res, next) {
    try {
      const { status, grade_level, syear_start, clist_id, search, name_contains, format } = req.query;
      let { students } = await studentsService.getAllStudents({
        page: 1,
        limit: EXPORT_LIMIT,
        status,
        grade_level,
        syear_start,
        clist_id,
        search,
        user: req.user,
      });
      // The class student list filters by "name or LRN contains", unlike the paged search.
      const needle = String(name_contains ?? "").toLowerCase();
      if (needle) {
        students = students.filter(
          (s) => `${s.fname} ${s.lname}`.toLowerCase().includes(needle) || s.lrn_number.includes(needle),
        );
      }
      const rows = studentExportRows(students, Boolean(clist_id));
      const csv = format === "csv";
      res.status(200).json({
        data: {
          downloadUrl: csv ? toCsvDataUrl(rows) : toXlsxDataUrl(rows, "Students"),
          fileName: `StudentList.${csv ? "csv" : "xlsx"}`,
        },
      });
    } catch (error) {
      next(error);
    }
  },


  /**
   * GET /students/search?lrn=<digits>
   * Public — no auth required. Exact match on a full 12-digit LRN; returns
   * at most one enrolled student with only the fields the registration UI
   * displays (student_id, lrn_number, fname, lname, grade_level, is_verified).
   */
  async searchByLRN(req, res, next) {
    try {
      const { lrn } = req.query;
      const results = await studentsService.searchByLRN(lrn);
      res.status(200).json({ data: results });
    } catch (error) {
      next(error);
    }
  },

  async lookupStudents(req, res, next) {
    try {
      const { q, clist_id } = req.query;
      const results = await studentsService.lookupStudents(q, req.user, clist_id);
      res.status(200).json({ data: results });
    } catch (error) {
      next(error);
    }
  },

  async getAllStudents(req, res, next) {
    try {
      const {
        page = 1,
        limit = 10,
        status,
        grade_level,
        syear_start,
        clist_id,
        search,
      } = req.query;
      const result = await studentsService.getAllStudents({
        page,
        limit,
        status,
        grade_level,
        syear_start,
        clist_id,
        search,
        user: req.user,
      });

      res.status(200).json({
        data: result.students,
        pagination: result.pagination,
      });
    } catch (error) {
      next(error);
    }
  },

  async getStudentById(req, res, next) {
    try {
      const { id } = req.params;
      if (!(await studentsService.canAccessStudent(req.user, parseInt(id)))) {
        return res.status(403).json({ message: "Insufficient permissions" });
      }
      const student = await studentsService.getStudentById(parseInt(id));

      res.status(200).json({
        data: student,
      });
    } catch (error) {
      if (error.message === "Student not found") {
        return res.status(404).json({ message: error.message });
      }
      next(error);
    }
  },

  async createStudent(req, res, next) {
    try {
      const studentData = req.body;
      const student = await studentsService.createStudent(studentData);

      res.status(201).json({
        message: "Student created successfully",
        data: student,
      });
    } catch (error) {
      if (error.message === "Grade level not found") {
        return res.status(404).json({ message: error.message });
      }
      if (error.message === "A student with this LRN already exists for this school year") {
        return res.status(409).json({ message: error.message });
      }
      next(error);
    }
  },

  async importStudents(req, res, next) {
    try {
      if (!req.file) {
        return fileError(
          res,
          "No file uploaded. Choose an .xlsx or .csv student list and upload it in the 'file' field.",
        );
      }

      const extensionError = getUploadExtensionError(req.file.originalname);
      if (extensionError) return fileError(res, extensionError);

      let worksheetRows = [];
      try {
        const workbook = readImportWorkbook(req.file);
        const firstSheetName = workbook.SheetNames[0];
        if (!firstSheetName) {
          return fileError(
            res,
            "The workbook has no worksheets. Upload a valid .xlsx or .csv student list.",
          );
        }
        worksheetRows = readSheetRows(workbook.Sheets[firstSheetName]);
      } catch {
        return fileError(
          res,
          "The file is corrupt or not a valid .xlsx or .csv file. Open it in Excel, save it again and upload it.",
        );
      }

      if (!worksheetRows.some((cols) => cols.some((cell) => toCellValue(cell)))) {
        return fileError(
          res,
          "The workbook is empty. Add the header row and at least one student, then upload it again.",
        );
      }

      const headerRowIndex = worksheetRows.findIndex((cols) =>
        cols.some((cell) => toCellValue(cell)),
      );
      const headers = worksheetRows[headerRowIndex].map(normalizeHeader);

      const columns = resolveStudentColumns(headers);
      const gradeIdx = headers.indexOf("grade level");
      // The exported list combines both as "Grade 1 - Section".
      const gradeSectionIdx = headers.indexOf("grade - section");
      const statusIdx = headers.indexOf("status");
      const missingColumns = [
        ...columns.missing,
        ...(gradeIdx === -1 && gradeSectionIdx === -1 ? ["Grade Level"] : []),
        ...columns.missingYears,
      ];

      if (missingColumns.length > 0) {
        return fileError(res, describeMissingColumns(missingColumns, STUDENT_TEMPLATE_ROWS[0]));
      }

      const rows = [];
      worksheetRows.slice(headerRowIndex + 1).forEach((cols, index) => {
        if (!cols.some((cell) => toCellValue(cell))) return;
        rows.push({
          rowNumber: headerRowIndex + index + 2,
          ...columns.read(cols),
          grade_level:
            gradeIdx !== -1
              ? toCellValue(cols[gradeIdx])
              : toCellValue(cols[gradeSectionIdx]).split(/\s+-\s+/)[0],
          status: statusIdx === -1 ? "" : toCellValue(cols[statusIdx]),
        });
      });

      const result = await studentsService.importStudents(rows);

      res.status(200).json(
        buildImportBody({
          counts: result.counts,
          failures: result.failures,
          warnings: result.warnings,
          extra: { data: result.students },
        }),
      );
    } catch (error) {
      if (sendImportError(error, res)) return;
      next(error);
    }
  },

  async getImportTemplate(req, res, next) {
    try {
      if (String(req.query.format ?? "").toLowerCase() === "csv") {
        return res.status(200).json({
          data: {
            downloadUrl: toCsvDataUrl(STUDENT_TEMPLATE_ROWS),
            fileName: "StudentList_Template.csv",
          },
        });
      }
      const bucket =
        process.env.SUPABASE_BUCKET_TEMPLATES ||
        process.env.SUPABASE_BUCKET_TEACHER ||
        "teacher-files";
      const filePath = process.env.SUPABASE_STUDENT_IMPORT_TEMPLATE_PATH;
      const fallbackFileName = "StudentList_Template.xlsx";

      if (!filePath) {
        return res.status(200).json({
          data: {
            downloadUrl: toXlsxDataUrl(STUDENT_TEMPLATE_ROWS, "Template"),
            fileName: fallbackFileName,
          },
        });
      }

      const downloadUrl = await createSignedUrlForPath(bucket, filePath, 60 * 10);
      const fileName = filePath.split("/").pop() || fallbackFileName;

      res.status(200).json({
        data: {
          downloadUrl,
          fileName,
        },
      });
    } catch (error) {
      next(error);
    }
  },

  async updateStudent(req, res, next) {
    try {
      const { id } = req.params;
      const updateData = req.body;

      const student = await studentsService.updateStudent(
        parseInt(id),
        updateData,
      );

      res.status(200).json({
        message: "Student updated successfully",
        data: student,
      });
    } catch (error) {
      if (error.message === "Student not found") {
        return res.status(404).json({ message: error.message });
      }
      if (error.message === "Grade level not found") {
        return res.status(404).json({ message: error.message });
      }
      if (error.message === "A student with this LRN already exists for this school year") {
        return res.status(409).json({ message: error.message });
      }
      next(error);
    }
  },

  async deleteStudent(req, res, next) {
    try {
      const { id } = req.params;
      await studentsService.deleteStudent(parseInt(id));

      res.status(200).json({
        message: "Student deleted successfully",
      });
    } catch (error) {
      if (error.message === "Student not found") {
        return res.status(404).json({ message: error.message });
      }
      next(error);
    }
  },

  async getStudentGrades(req, res, next) {
    try {
      const { id } = req.params;
      if (!(await studentsService.canAccessStudent(req.user, parseInt(id)))) {
        return res.status(403).json({ message: "Insufficient permissions" });
      }
      const grades = await studentsService.getStudentGrades(parseInt(id));

      res.status(200).json({
        data: grades,
      });
    } catch (error) {
      if (error.message === "Student not found") {
        return res.status(404).json({ message: error.message });
      }
      next(error);
    }
  },

  async exportQuarterlyGrades(req, res, next) {
    try {
      const { id } = req.params;
      if (!(await studentsService.canExportStudent(req.user, parseInt(id, 10)))) {
        return res.status(403).json({ message: "Insufficient permissions" });
      }
      const exportedFile = await studentsService.exportQuarterlyGrades(
        parseInt(id, 10),
      );

      res.setHeader("Content-Type", exportedFile.contentType);
      res.setHeader(
        "Content-Disposition",
        `attachment; filename="${exportedFile.fileName}"`,
      );
      return res.send(exportedFile.buffer);
    } catch (error) {
      if (error.message === "Student not found") {
        return res.status(404).json({ message: error.message });
      }
      next(error);
    }
  },

  async getStudentAttendance(req, res, next) {
    try {
      const { id } = req.params;
      if (!(await studentsService.canAccessStudent(req.user, parseInt(id)))) {
        return res.status(403).json({ message: "Insufficient permissions" });
      }
      const attendance = await studentsService.getStudentAttendance(
        parseInt(id),
      );

      res.status(200).json({
        data: attendance,
      });
    } catch (error) {
      if (error.message === "Student not found") {
        return res.status(404).json({ message: error.message });
      }
      next(error);
    }
  },
};

module.exports = studentsController;
