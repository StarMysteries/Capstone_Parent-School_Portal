const studentsService = require("../services/students.service");
const XLSX = require("xlsx");
const { readCsvWorkbook } = require("../utils/csvReader");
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

const toLrnValue = (value) => {
  if (typeof value === "number" && Number.isFinite(value)) {
    return Math.trunc(value).toString();
  }
  return toCellValue(value);
};

const createStudentTemplateDataUrl = () => {
  const workbook = XLSX.utils.book_new();
  const worksheet = XLSX.utils.aoa_to_sheet([
    [
      "First Name",
      "Last Name",
      "Sex",
      "LRN Number",
      "Grade Level",
      "School Year Start",
      "School Year End",
    ],
  ]);

  XLSX.utils.book_append_sheet(workbook, worksheet, "Template");

  const buffer = XLSX.write(workbook, { type: "buffer", bookType: "xlsx" });
  return `data:application/vnd.openxmlformats-officedocument.spreadsheetml.sheet;base64,${buffer.toString("base64")}`;
};

const studentsController = {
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
          "No file uploaded. Choose a .csv student list and upload it in the 'file' field.",
        );
      }

      const fileName = String(req.file.originalname || "").toLowerCase();
      if (!fileName.endsWith(".csv")) {
        return fileError(
          res,
          "Invalid file type. Only .csv files are allowed. Save the student list as CSV and try again.",
        );
      }

      let worksheetRows = [];
      try {
        const workbook = readCsvWorkbook(req.file.buffer);
        const firstSheetName = workbook.SheetNames[0];
        if (!firstSheetName) {
          return fileError(
            res,
            "The CSV file could not be read: no data found. Upload a valid .csv student list.",
          );
        }
        worksheetRows = XLSX.utils.sheet_to_json(workbook.Sheets[firstSheetName], {
          header: 1,
          defval: "",
          raw: true,
          blankrows: true,
          range: 0,
        });
      } catch {
        return fileError(
          res,
          "The CSV file is corrupt or unreadable. Re-export the student list as .csv and upload it again.",
        );
      }

      if (!worksheetRows.some((cols) => cols.some((cell) => toCellValue(cell)))) {
        return fileError(
          res,
          "The CSV file is empty. Add the header row and at least one student, then upload it again.",
        );
      }

      const headerRowIndex = worksheetRows.findIndex((cols) =>
        cols.some((cell) => toCellValue(cell)),
      );
      const headers = worksheetRows[headerRowIndex].map(normalizeHeader);

      const columns = {
        "First Name": headers.indexOf("first name"),
        "Last Name": headers.indexOf("last name"),
        Sex: headers.indexOf("sex"),
        "LRN Number": headers.indexOf("lrn number"),
        "Grade Level": headers.indexOf("grade level"),
        "School Year Start": headers.indexOf("school year start"),
        "School Year End": headers.indexOf("school year end"),
      };
      const missingColumns = Object.keys(columns).filter((name) => columns[name] === -1);

      if (missingColumns.length > 0) {
        return fileError(
          res,
          describeMissingColumns(missingColumns, Object.keys(columns)),
        );
      }

      const rows = [];
      worksheetRows.slice(headerRowIndex + 1).forEach((cols, index) => {
        if (!cols.some((cell) => toCellValue(cell))) return;
        rows.push({
          rowNumber: headerRowIndex + index + 2,
          fname: toCellValue(cols[columns["First Name"]]),
          lname: toCellValue(cols[columns["Last Name"]]),
          sex: toCellValue(cols[columns.Sex]),
          lrn: toLrnValue(cols[columns["LRN Number"]]),
          grade_level: toCellValue(cols[columns["Grade Level"]]),
          syear_start: toCellValue(cols[columns["School Year Start"]]),
          syear_end: toCellValue(cols[columns["School Year End"]]),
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

      if (!filePath) {
        return res.status(200).json({
          data: {
            downloadUrl: createStudentTemplateDataUrl(),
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
      if (!(await studentsService.canAccessStudent(req.user, parseInt(id, 10)))) {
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
