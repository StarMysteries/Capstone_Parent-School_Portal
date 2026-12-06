const express = require('express');
const { body, param, query } = require('express-validator');
const classesController = require('../controllers/classes.controller');
const validate = require('../middlewares/validation');
const { authenticate, authorize } = require('../middlewares/auth');
const multer = require('multer');
const path = require('path');

const router = express.Router();

const timePattern = /^([01]\d|2[0-3]):([0-5]\d)$/;

// Configure multer for memory storage
const storage = multer.memoryStorage();
const upload = multer({
  storage: storage,
  limits: { fileSize: 5 * 1024 * 1024, files: 1 },
});

// Class schedule images: JPG/PNG only (matches the allowed teacher_files types)
const SCHEDULE_MIME_TYPES = ['image/jpeg', 'image/jpg', 'image/png'];
const SCHEDULE_EXTENSIONS = ['.jpg', '.jpeg', '.png'];
const scheduleUpload = multer({
  storage: storage,
  limits: { fileSize: 5 * 1024 * 1024, files: 1 },
  fileFilter: (req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase();
    if (SCHEDULE_MIME_TYPES.includes(file.mimetype) && SCHEDULE_EXTENSIONS.includes(ext)) {
      return cb(null, true);
    }
    const err = new Error('Only JPG and PNG images are allowed for the class schedule');
    err.status = 400;
    cb(err);
  },
});

// All routes require authentication
router.use(authenticate);

// Get all class lists
router.get('/',
  authorize('Teacher', 'Admin', 'Principal'),
  [
    query('school_year').optional().isInt(),
    query('grade_level').optional().isInt(),
    query('page').optional().isInt({ min: 1 }),
    query('limit').optional().isInt({ min: 1, max: 100 })
  ],
  validate,
  classesController.getAllClasses
);

// Get teacher's classes (same user_id as adviser / subject teacher; empty list if none)
router.get('/teacher/list',
  authorize('Teacher', 'Admin', 'Principal'),
  classesController.getTeacherClasses
);

// Get teacher's subjects
router.get('/subjects/teacher',
  authorize('Teacher', 'Admin', 'Principal'),
  classesController.getTeacherSubjects
);

// Get all subjects
router.get('/subjects/all',
  authorize('Teacher', 'Admin', 'Principal'),
  [
    query('page').optional().isInt({ min: 1 }),
    query('limit').optional().isInt({ min: 1, max: 100 })
  ],
  validate,
  classesController.getAllSubjects
);

// Get all sections
router.get('/sections/all',
  authorize('Teacher', 'Admin', 'Principal'),
  [query('gl_id').optional().isInt({ min: 1 })],
  validate,
  classesController.getAllSections
);

// Download grade sheet template
router.get('/grade-sheet-template',
  authorize('Teacher', 'Admin', 'Principal'),
  classesController.downloadGradeSheetTemplate
);

// Download subject teacher grade sheet template
router.get('/subject-grade-sheet-template',
  authorize('Teacher', 'Admin', 'Principal'),
  classesController.downloadSubjectGradeSheetTemplate
);

// Download attendance template
router.get('/attendance-template',
  authorize('Teacher', 'Admin', 'Principal'),
  classesController.downloadAttendanceTemplate
);

// Get all grade levels
router.get('/grade-levels/all',
  authorize('Teacher', 'Admin', 'Principal'),
  classesController.getAllGradeLevels
);

// Create section
router.post('/sections',
  authorize('Principal'),
  [
    body('gl_id').isInt({ min: 1 }).withMessage('Grade level is required'),
    body('section_name').isString().trim().isLength({ min: 1, max: 50 })
      .withMessage('Section name must be between 1 and 50 characters')
  ],
  validate,
  classesController.createSection
);

// Delete section
router.delete('/sections/:id',
  authorize('Principal'),
  param('id').isInt(),
  validate,
  classesController.deleteSection
);

// Quarterly general averages per student (class adviser, Admin, Principal)
router.get('/:id/quarterly-averages',
  authorize('Teacher', 'Admin', 'Principal'),
  param('id').isInt(),
  validate,
  classesController.getQuarterlyAverages
);

// Get class by ID
router.get('/:id',
  authorize('Teacher', 'Admin', 'Principal'),
  param('id').isInt(),
  validate,
  classesController.getClassById
);

// Create class (Admin only)
router.post('/',
  authorize('Admin', 'Principal'),
  [
    body('gl_id').isInt(),
    body('section_id').isInt(),
    body('class_adviser').isInt().withMessage('Class adviser is required'),
    body('curriculum').isInt({ min: 1, max: 2147483647 }).withMessage('Curriculum is required'),
    body('syear_start').isInt({ min: 2000, max: 2100 }),
    body('syear_end').isInt({ min: 2000, max: 2100 }),
    body('class_sched').optional()
  ],
  validate,
  classesController.createClass
);

// Update class
router.put('/:id',
  authorize('Admin', 'Principal'),
  [
    param('id').isInt(),
    body('gl_id').optional().isInt(),
    body('section_id').optional().isInt(),
    body('class_adviser').optional().isInt(),
    body('curriculum').optional().isInt({ min: 1, max: 2147483647 }),
    body('class_sched').optional()
  ],
  validate,
  classesController.updateClass
);

// Upload class schedule image
router.post(
  '/:id/upload-schedule',
  authorize('Teacher', 'Admin', 'Principal'),
  param('id').isInt(),
  scheduleUpload.single('file'),
  validate,
  classesController.uploadClassSchedule
);

// Delete class
router.delete('/:id',
  authorize('Admin', 'Principal'),
  param('id').isInt(),
  validate,
  classesController.deleteClass
);

// Add subject to class
router.post('/:id/subjects',
  authorize('Admin', 'Principal'),
  [
    param('id').isInt(),
    body('subject_id').isInt(),
    body('time_start').optional().matches(timePattern),
    body('time_end').optional().matches(timePattern),
    body('subject_teacher').optional().isInt()
  ],
  validate,
  classesController.addSubjectToClass
);

// Subjects the class's grade level allows and the class does not have yet
router.get('/:id/available-subjects',
  authorize('Admin', 'Principal'),
  param('id').isInt(),
  validate,
  classesController.getAvailableSubjectsForClass
);

// Remove subject from class
router.delete('/:id/subjects/:srecordId',
  authorize('Admin', 'Principal'),
  [param('id').isInt(), param('srecordId').isInt()],
  validate,
  classesController.removeSubjectFromClass
);

// Get class subjects
router.get('/:id/subjects',
  authorize('Teacher', 'Admin', 'Principal'),
  param('id').isInt(),
  validate,
  classesController.getClassSubjects
);

// Assign teacher to subject
router.put('/subjects/:subjectId/assign-teacher',
  authorize('Admin', 'Principal'),
  [
    param('subjectId').isInt(),
    body('teacher_id').isInt().withMessage('Teacher is required'),
  ],
  validate,
  classesController.assignTeacherToSubject
);

// Add student to class
router.post('/:id/students',
  authorize('Teacher', 'Admin', 'Principal'),
  [
    param('id').isInt(),
    body('student_id').optional().isInt(),
    body('fname').optional().trim(),
    body('lname').optional().trim(),
    body('sex').optional().isIn(['Male', 'Female', 'M', 'F']),
    body('lrn_number').optional().isString().trim(),
    body('syear_start').optional().isInt({ min: 2000, max: 2100 }),
    body('syear_end').optional().isInt({ min: 2000, max: 2100 })
  ],
  validate,
  classesController.addStudentToClass
);

// Remove student from class
router.delete('/:id/students/:studentId',
  authorize('Teacher', 'Admin', 'Principal'),
  [
    param('id').isInt(),
    param('studentId').isInt()
  ],
  validate,
  classesController.removeStudentFromClass
);

// Add student to subject
router.post('/subjects/:subjectId/students/:studentId',
  authorize('Teacher', 'Admin', 'Principal'),
  [
    param('subjectId').isInt(),
    param('studentId').isInt()
  ],
  validate,
  classesController.addStudentToSubject
);

// Remove student from subject
router.delete('/subjects/:subjectId/students/:studentId',
  authorize('Teacher', 'Admin', 'Principal'),
  [
    param('subjectId').isInt(),
    param('studentId').isInt()
  ],
  validate,
  classesController.removeStudentFromSubject
);

// Update student grades
router.put('/subjects/:subjectId/students/:studentId/grades',
  authorize('Teacher', 'Admin', 'Principal'),
  [
    param('subjectId').isInt(),
    param('studentId').isInt(),
    body('q1_grade').optional({ nullable: true }).isInt({ min: 0, max: 100 }),
    body('q2_grade').optional({ nullable: true }).isInt({ min: 0, max: 100 }),
    body('q3_grade').optional({ nullable: true }).isInt({ min: 0, max: 100 }),
    body('q4_grade').optional({ nullable: true }).isInt({ min: 0, max: 100 }),
    body('reason').optional({ nullable: true }).isString().isLength({ max: 500 })
  ],
  validate,
  classesController.updateStudentGrades
);

// Grade change history for a student in a subject
router.get('/subjects/:subjectId/students/:studentId/grades/history',
  authorize('Admin', 'Principal', 'Teacher'),
  [
    param('subjectId').isInt().toInt(),
    param('studentId').isInt().toInt()
  ],
  validate,
  classesController.getGradeHistory
);

// Update attendance
router.post('/students/:studentId/attendance',
  authorize('Teacher', 'Admin', 'Principal'),
  [
    param('studentId').isInt(),
    body('school_days').isInt({ min: 0 }).toInt(),
    body('days_present').isInt({ min: 0 }).toInt(),
    body('days_absent').isInt({ min: 0 }).toInt(),
    body('month').isIn(['Jun', 'Jul', 'Aug', 'Sept', 'Oct', 'Nov', 'Dec', 'Jan', 'Feb', 'Mar', 'Apr'])
  ],
  validate,
  classesController.updateAttendance
);

router.get('/:id/export-grades-all-quarters',
  authorize('Teacher', 'Admin', 'Principal'),
  param('id').isInt(),
  validate,
  classesController.exportAllQuartersGrades
);

// Import class grades
router.post('/:id/import-grades',
  authorize('Teacher', 'Admin', 'Principal'),
  param('id').isInt(),
  upload.single('file'),
  validate,
  classesController.importClassGrades
);

// Import class adviser workbook via XLSX
router.post('/:id/import-grade-attendance',
  authorize('Teacher', 'Admin', 'Principal'),
  param('id').isInt(),
  upload.single('file'),
  validate,
  classesController.importClassWorkbook
);

// Import subject grades via XLSX
router.post('/subjects/:id/import-grades',
  authorize('Teacher', 'Admin', 'Principal'),
  param('id').isInt(),
  upload.single('file'),
  validate,
  classesController.importSubjectGrades
);

// Import class attendance via XLSX
router.post('/:id/import-attendance',
  authorize('Teacher', 'Admin', 'Principal'),
  param('id').isInt(),
  upload.single('file'),
  validate,
  classesController.importAttendance
);

// Import student list for a class via XLSX
router.post('/:id/import-students',
  authorize('Teacher', 'Admin', 'Principal'),
  param('id').isInt(),
  upload.single('file'),
  validate,
  classesController.importStudents
);

module.exports = router;
