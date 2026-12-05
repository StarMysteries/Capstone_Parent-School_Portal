const studentsService = require("../services/students.service");
const {
  getUploadExtensionError,
  resolveStudentColumns,
} = require("../utils/importValidation");
const {
  readXlsx,
  firstWorksheet,
  readSheetRows,
  toDataUrl,
} = require("../utils/spreadsheet");
const {
  readBundledTemplate,
  buildStudentList,
  studentListRow,
} = require("../utils/xlsxTemplates");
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

const STUDENT_EXPECTED_COLUMNS = [
  "First Name",
  "Last Name",
  "Sex",
  "LRN Number",
  "Grade Level",
  "School Year",
];

// shortcut: one unpaged query, enough for one school; stream or batch beyond this.
const EXPORT_LIMIT = 100000;

const studentsController = {
  /** GET /students/export: every student matching the table filters, all pages. */
  async exportStudents(req, res, next) {
    try {
      const { status, grade_level, syear_start, clist_id, search, name_contains } = req.query;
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
      const classView = Boolean(clist_id);
      const extraHeaders = classView ? [] : ["Section", "Status"];
      const rows = students.map((s) =>
        classView
          ? studentListRow(s)
          : [...studentListRow(s), s.section_name ?? "", s.status ?? ""],
      );
      const buffer = await buildStudentList(rows, extraHeaders);
      res.status(200).json({
        data: {
          downloadUrl: toDataUrl(buffer),
          fileName: "StudentList.xlsx",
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
          "No file uploaded. Choose an .xlsx student list and upload it in the 'file' field.",
        );
      }

      const extensionError = getUploadExtensionError(req.file.originalname);
      if (extensionError) return fileError(res, extensionError);

      const workbook = await readXlsx(req.file.buffer);
      const sheet = firstWorksheet(workbook);
      if (!sheet) {
        return fileError(
          res,
          "The workbook has no worksheets. Upload a valid .xlsx student list.",
        );
      }
      const worksheetRows = readSheetRows(sheet);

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
        return fileError(res, describeMissingColumns(missingColumns, STUDENT_EXPECTED_COLUMNS));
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
      const bucket =
        process.env.SUPABASE_BUCKET_TEMPLATES ||
        process.env.SUPABASE_BUCKET_TEACHER ||
        "teacher-files";
      const filePath = process.env.SUPABASE_STUDENT_IMPORT_TEMPLATE_PATH;
      const fallbackFileName = "StudentList_Template.xlsx";

      if (filePath) {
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
          // Storage not configured or unreachable: serve the bundled styled template.
        }
      }

      return res.status(200).json({
        data: {
          downloadUrl: toDataUrl(await readBundledTemplate("studentList")),
          fileName: fallbackFileName,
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
