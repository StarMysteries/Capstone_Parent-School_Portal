const express = require('express');
const XLSX = require('xlsx');
const { authenticate, authorize } = require('../middlewares/auth');
const { toCsv, CSV_MIME_TYPE } = require('../utils/importValidation');

const router = express.Router();

// All routes require authentication and appropriate roles
router.use(authenticate);
router.use(authorize('Admin', 'Principal', 'Teacher'));

// ?format=xlsx (default) or ?format=csv
const sendTemplate = (res, rows, baseName) => {
  const format = String(res.req.query.format ?? 'xlsx').toLowerCase();
  if (format === 'csv') {
    res.setHeader('Content-Type', CSV_MIME_TYPE);
    res.setHeader('Content-Disposition', `attachment; filename="${baseName}.csv"`);
    return res.send(toCsv(rows));
  }
  if (format !== 'xlsx') {
    return res.status(400).json({
      success: false,
      message: `Unsupported format "${res.req.query.format}". This template is available as .xlsx or .csv.`,
    });
  }

  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(rows), 'Template');
  const buffer = XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' });

  res.setHeader(
    'Content-Type',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  );
  res.setHeader('Content-Disposition', `attachment; filename="${baseName}.xlsx"`);
  return res.send(buffer);
};

/**
 * GET /api/templates/student-list
 */
router.get('/student-list', (req, res) =>
  sendTemplate(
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
    'student-list-template'
  )
);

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
 * GET /api/templates/grades
 */
router.get('/grades', (req, res) =>
  sendTemplate(res, GRADES_TEMPLATE_ROWS, 'grades-import-template')
);

/**
 * GET /api/templates/attendance
 */
router.get('/attendance', (req, res) =>
  sendTemplate(res, ATTENDANCE_TEMPLATE_ROWS, 'attendance-template')
);

module.exports = router;
