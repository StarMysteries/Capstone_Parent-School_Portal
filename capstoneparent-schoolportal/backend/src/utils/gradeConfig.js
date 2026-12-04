const { generateElementaryReportCard, generateKindergartenReportCard } = require('./reportCardGenerator');

const GRADE_GENERATORS = {
  'Kindergarten': generateKindergartenReportCard,
  'Grade 1':      generateElementaryReportCard,
  'Grade 2':      generateElementaryReportCard,
  'Grade 3':      generateElementaryReportCard,
  'Grade 4':      generateElementaryReportCard,
  'Grade 5':      generateElementaryReportCard,
  'Grade 6':      generateElementaryReportCard,
};

// Grades where the class adviser teaches every subject.
const SELF_CONTAINED_GRADES = ['Kindergarten', 'Grade 1', 'Grade 2'];
const isSelfContainedGrade = (gradeLevel) => SELF_CONTAINED_GRADES.includes(gradeLevel);

// Advisers of Grade 3-6 classes only view grades; subject teachers enter them.
const VIEW_ONLY_ADVISER_GRADES = ['Grade 3', 'Grade 4', 'Grade 5', 'Grade 6'];
const isViewOnlyAdviserGrade = (gradeLevel) => VIEW_ONLY_ADVISER_GRADES.includes(gradeLevel);

const generateReportCard = (gradeLevel) => GRADE_GENERATORS[gradeLevel] ?? null;

module.exports = { generateReportCard, isSelfContainedGrade, isViewOnlyAdviserGrade };