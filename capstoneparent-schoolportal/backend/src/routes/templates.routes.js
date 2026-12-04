const express = require('express');
const XLSX = require('xlsx');
const { authenticate, authorize } = require('../middlewares/auth');

const router = express.Router();

// All routes require authentication and appropriate roles
router.use(authenticate);
router.use(authorize('Admin', 'Principal', 'Teacher'));

const sendWorkbookTemplate = (res, rows, downloadName) => {
  const workbook = XLSX.utils.book_new();
  const worksheet = XLSX.utils.aoa_to_sheet(rows);
  XLSX.utils.book_append_sheet(workbook, worksheet, 'Template');
  const buffer = XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' });

  res.setHeader(
    'Content-Type',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  );
  res.setHeader('Content-Disposition', `attachment; filename="${downloadName}"`);
  res.send(buffer);
};

/**
 * GET /api/templates/student-list (always .xlsx; CSV imports are no longer accepted)
 */
router.get('/student-list', (req, res) =>
  sendWorkbookTemplate(
    res,
    [[
      'First Name',
      'Last Name',
      'Sex',
      'LRN Number',
      'Grade Level',
      'School Year Start',
      'School Year End',
    ]],
    'student-list-template.xlsx'
  )
);

// Both templates are .xlsx only; an explicit request for any other format is rejected.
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
  ["", "", "", "", "", "", "", "", "", "", "", 0],
  ["", "", "", "", "", "", "", "", "", "", "", 0],
  ["", "", "", "", "", "", "", "", "", "", "", 0],
  ["", "", "", "", "", "", "", "", "", "", "", 0],
  ["", "", "", "", "", "", "", "", "", "", "", 0],
  ["", "", "", "", "", "", "", "", "", "", "", 0],
  ["", "", "", "", "", "", "", "", "", "", "", 0],
  ["", "", "", "", "", "", "", "", "", "", "", 0],
  ["", "", "", "", "", "", "", "", "", "", "", 0],
  ["", "", "", "", "", "", "", "", "", "", "", 0],
  ["", "", "", "", "", "", "", "", "", "", "", 0],
  ["", "", "", "", "", "", "", "", "", "", "", 0],
  ["", "", "", "", "", "", "", "", "", "", "", 0],
  ["", "", "", "", "", "", "", "", "", "", "", 0],
  ["", "", "", "", "", "", "", "", "", "", "", 0],
  ["", "", "", "", "", "", "", "", "", "", "", 0],
  ["", "", "", "", "", "", "", "", "", "", "", 0],
  ["", "", "", "", "", "", "", "", "", "", "", 0],
  ["", "", "", "", "", "", "", "", "", "", "", 0],
  ["", "", "", "", "", "", "", "", "", "", "", 0],
  ["", "", "", "", "", "", "", "", "", "", "", 0],
  ["", "", "", "", "", "", "", "", "", "", "", 0],
  ["", "", "", "", "", "", "", "", "", "", "", 0],
  ["", "", "", "", "", "", "", "", "", "", "", 0],
  ["", "", "", "", "", "", "", "", "", "", "", 0],
  ["", "", "", "", "", "", "", "", "", "", "", 0],
  ["", "", "", "", "", "", "", "", "", "", "", 0],
  ["", "", "", "", "", "", "", "", "", "", "", 0],
  ["", "", "", "", "", "", "", "", "", "", "", 0],
  ["", "", "", "", "", "", "", "", "", "", "", 0],
];

/**
 * GET /api/templates/grades (.xlsx only)
 */
router.get('/grades', requireXlsxFormat, (req, res) =>
  sendWorkbookTemplate(res, GRADES_TEMPLATE_ROWS, 'grades-import-template.xlsx')
);

/**
 * GET /api/templates/attendance (.xlsx only)
 */
router.get('/attendance', requireXlsxFormat, (req, res) =>
  sendWorkbookTemplate(res, ATTENDANCE_TEMPLATE_ROWS, 'attendance-template.xlsx')
);

module.exports = router;
