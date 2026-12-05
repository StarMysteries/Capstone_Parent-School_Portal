const express = require('express');
const { authenticate, authorize } = require('../middlewares/auth');
const { writeXlsx, XLSX_MIME_TYPE } = require('../utils/spreadsheet');
const { readBundledTemplate } = require('../utils/xlsxTemplates');

const router = express.Router();

// All routes require authentication and appropriate roles
router.use(authenticate);
router.use(authorize('Admin', 'Principal', 'Teacher'));

// Templates are .xlsx only; an explicit request for any other format is rejected.
const requireXlsxFormat = (req, res, next) => {
  const format = String(req.query.format ?? 'xlsx').toLowerCase();
  if (format !== 'xlsx') {
    return res.status(400).json({
      success: false,
      message: `Unsupported format "${req.query.format}". This template is only available as .xlsx.`,
    });
  }
  next();
};

const sendBuffer = (res, buffer, downloadName) => {
  res.setHeader('Content-Type', XLSX_MIME_TYPE);
  res.setHeader('Content-Disposition', `attachment; filename="${downloadName}"`);
  return res.send(buffer);
};

const sendWorkbookTemplate = async (res, rows, downloadName) => {
  const buffer = await writeXlsx([['Template', rows]]);
  return sendBuffer(res, buffer, downloadName);
};

/**
 * GET /api/templates/student-list (always .xlsx)
 */
router.get('/student-list', requireXlsxFormat, async (req, res, next) => {
  try {
    return sendBuffer(res, await readBundledTemplate('studentList'), 'student-list-template.xlsx');
  } catch (error) {
    return next(error);
  }
});

const GRADES_TEMPLATE_ROWS = [
  ["Subject Title", "LRN Number", "Q1", "Q2", "Q3", "Q4"],
  ["Filipino", "123456789021", 88, 90, 89, 91],
  ["Filipino", "123456789020", 85, 87, 86, 88],
  ["Filipino", "123456789018", 90, 91, 92, 93],
  ["Filipino", "123456789016", 84, 85, 83, 86],
  ["Filipino", "123456789012", 87, 88, 89, 90],
  ["Mathematics", "123456789021", 91, 92, 93, 94],
  ["Mathematics", "123456789020", 86, 88, 87, 89],
  ["Mathematics", "123456789018", 89, 90, 91, 92],
  ["Mathematics", "123456789016", 82, 84, 85, 86],
  ["Mathematics", "123456789012", 88, 89, 90, 91],
];

const ATTENDANCE_TEMPLATE_ROWS = [
  ["LRN Number", "No. of Days Absent", "", "", "", "", "", "", "", "", "", "TOTAL ABSENCES"],
  ["", "Jun", "Jul", "Aug", "Sept", "Oct", "Nov", "Dec", "Jan", "Feb", "Mar", ""],
  ["NUMBER OF SCHOOL DAYS", "", "", "", "", "", "", "", "", "", "", 0],
  ...Array.from({ length: 30 }, () => ["", "", "", "", "", "", "", "", "", "", "", 0]),
];

/**
 * GET /api/templates/grades
 */
router.get('/grades', requireXlsxFormat, (req, res, next) =>
  sendWorkbookTemplate(res, GRADES_TEMPLATE_ROWS, 'grades-import-template.xlsx').catch(next)
);

/**
 * GET /api/templates/attendance
 */
router.get('/attendance', requireXlsxFormat, (req, res, next) =>
  sendWorkbookTemplate(res, ATTENDANCE_TEMPLATE_ROWS, 'attendance-template.xlsx').catch(next)
);

module.exports = router;
