const { Prisma } = require("@prisma/client");
const { clampLimit } = require("../utils/pagination");
const prisma = require("../config/database");
const { toUpperCaseName } = require("../utils/titleCase");
const { findOrThrow } = require("../utils/findOrThrow");
const { withNameLock } = require("../utils/nameLock");
const {
  toDbTime,
  parseSchedule,
  fromDbTime,
  parseBreaks,
  breakSchedule,
  teacherConflictMap,
  schedulesOverlap,
  withSchedule,
} = require("../utils/subjectSchedule");
const {
  normalizeSubjectTitle,
  describeIdentityMismatch,
  describeLrnProblem,
} = require("../utils/importValidation");
const {
  createZipBuffer,
  sanitizeFileName,
} = require("../utils/gradeExport");
const {
  generateReportCard,
  isSelfContainedGrade,
  isViewOnlyAdviserGrade,
  quarterGeneralAverages,
} = require("../utils/gradeConfig");
const {
  ImportError,
  createFailure,
  assertSomethingImportable,
  validateStudentFields,
  LRN_PATTERN,
} = require("../utils/importResult");

const UPDATABLE_CLASS_FIELDS = [
  "gl_id",
  "section_id",
  "class_adviser",
  "curriculum",
  "syear_start",
  "syear_end",
];

const SECTION_NAME_MAX_LENGTH = 50;

const httpError = (status, message) => {
  const error = new Error(message);
  error.status = status;
  return error;
};

const validateSectionInput = async (data = {}) => {
  const glId = Number(data.gl_id);
  if (data.gl_id === undefined || data.gl_id === null || !Number.isInteger(glId)) {
    throw httpError(400, "Grade level is required");
  }

  const sectionName =
    typeof data.section_name === "string" ? data.section_name.trim().toUpperCase() : "";
  if (sectionName.length < 1 || sectionName.length > SECTION_NAME_MAX_LENGTH) {
    throw httpError(
      400,
      `Section name must be between 1 and ${SECTION_NAME_MAX_LENGTH} characters`,
    );
  }

  const gradeLevel = await prisma.gradeLevel.findUnique({
    where: { gl_id: glId },
  });
  if (!gradeLevel) {
    throw httpError(404, "Grade level not found");
  }

  return { gl_id: glId, section_name: sectionName };
};

// Section names are unique across all grade levels, ignoring letter case.
const SECTION_NAME_LOCK = 7002;
const SCHEDULE_LOCK = 7003;

const ensureSectionNameAvailable = async (db, sectionName, excludeSectionId) => {
  const duplicate = await db.section.findFirst({
    where: {
      section_name: { equals: sectionName, mode: "insensitive" },
      ...(excludeSectionId ? { NOT: { section_id: excludeSectionId } } : {}),
    },
    select: { section_id: true },
  });
  if (duplicate) {
    throw httpError(409, "A section with this name already exists");
  }
};

// Legacy sections (gl_id null) are allowed with any grade; they are not auto-assigned.
const assertSectionMatchesGrade = async (section, glId) => {
  if (section.gl_id === null || section.gl_id === undefined) return;
  if (section.gl_id === glId) return;

  const sectionGrade = await prisma.gradeLevel.findUnique({
    where: { gl_id: section.gl_id },
    select: { grade_level: true },
  });
  const gradeLabel = String(sectionGrade?.grade_level ?? section.gl_id);
  throw httpError(
    400,
    `Section ${section.section_name} belongs to ${/^grade\b/i.test(gradeLabel) ? gradeLabel : `Grade ${gradeLabel}`}`,
  );
};

const normalizeSex = (sex) => {
  if (sex === "Female" || sex === "F") return "F";
  return "M";
};

// A student record is unique per LRN and school year.
const studentYearKey = (lrn, syearStart, syearEnd) => `${lrn}|${syearStart}|${syearEnd}`;

const isClassImportStudentUnchanged = (existingStudent, payload) =>
  existingStudent &&
  existingStudent.fname === payload.fname &&
  existingStudent.lname === payload.lname &&
  existingStudent.sex === payload.sex &&
  existingStudent.lrn_number === payload.lrn_number &&
  existingStudent.gl_id === payload.gl_id &&
  existingStudent.syear_start === payload.syear_start &&
  existingStudent.syear_end === payload.syear_end &&
  existingStudent.status === payload.status;

const ensureStudentMatchesClassGrade = (student, classData) => {
  if (student.gl_id !== classData.gl_id) {
    throw new Error("Student grade level does not match this class");
  }
};


const assertActiveUser = async (db, userId, label) => {
  const user = await findOrThrow(
    () => db.user.findUnique({ where: { user_id: userId } }),
    `${label} not found`,
  );
  if (user.account_status !== "Active") {
    throw new Error(`${label} account is inactive and cannot be assigned`);
  }
  return user;
};

// One adviser class per school year; the error names the class that blocks it.
const assertAdviserFree = async (db, adviserId, syearStart, excludeClassId) => {
  const existing = await db.classList.findFirst({
    where: {
      class_adviser: adviserId,
      syear_start: syearStart,
      ...(excludeClassId ? { NOT: { clist_id: excludeClassId } } : {}),
    },
    include: {
      grade_level: true,
      section: true,
      adviser: { select: { fname: true, lname: true } },
    },
  });
  if (existing) {
    throw conflict(
      `${existing.adviser.fname} ${existing.adviser.lname} is already class adviser of ${existing.grade_level.grade_level} - ${existing.section.section_name} for SY ${existing.syear_start}-${existing.syear_end}`,
    );
  }
};

const badRequest = (message) => Object.assign(new Error(message), { status: 400 });

const conflict = (message) => Object.assign(new Error(message), { status: 409 });

const describeClass = (c) =>
  `${c.grade_level.grade_level} - ${c.section.section_name} for SY ${c.syear_start}-${c.syear_end}`;

const NEEDS_SCHEDULE_MESSAGE = "Set the subject schedule before assigning a teacher";

const presentBreak = (b) => ({
  kind: b.kind,
  time_start: fromDbTime(b.time_start),
  time_end: fromDbTime(b.time_end),
});

const breakLabel = (kind) => (kind === "RECESS" ? "Recess" : "Lunch");

// Teachers whose other subjects (same school year) clash with a subject's schedule, keyed by user_id.
// `scheduleOverride` tests a not-yet-saved schedule. Empty when the subject is unscheduled or self-contained.
const loadTeacherConflicts = async (db, srecordId, scheduleOverride) => {
  const record = await db.subjectRecord.findUnique({
    where: { srecord_id: srecordId },
    include: {
      days: true,
      class_lists: { include: { class_list: { include: { grade_level: true } } } },
    },
  });
  if (!record) return {};
  const own = withSchedule(record);
  const schedule = scheduleOverride ?? (own.time_start && own.days.length ? own : null);
  if (!schedule) return {};
  const classes = record.class_lists.map((l) => l.class_list);
  if (classes.some((c) => isSelfContainedGrade(c.grade_level.grade_level))) return {};

  const result = {};
  for (const year of classes) {
    const others = await db.subjectRecord.findMany({
      where: {
        srecord_id: { not: srecordId },
        subject_teacher: { not: null },
        time_start: { not: null },
        class_lists: { some: { class_list: { syear_start: year.syear_start, syear_end: year.syear_end } } },
      },
      include: {
        days: true,
        class_lists: { include: { class_list: { include: { grade_level: true, section: true } } } },
      },
    });
    const entries = others.flatMap((o) => {
      const sched = withSchedule(o);
      return o.class_lists.map((l) => ({
        ...sched,
        teacher_id: o.subject_teacher,
        class_label: describeClass(l.class_list),
        syear_start: l.class_list.syear_start,
        syear_end: l.class_list.syear_end,
      }));
    });
    Object.assign(result, teacherConflictMap(schedule, year, entries, srecordId));
  }
  return result;
};

const describeTeacherConflict = (c) =>
  `${c.subject_name} in ${c.class_label} (${c.time_start}-${c.time_end} ${c.days.join("")})`;

// An adviser of a self-contained grade (K-2) teaches every subject of that class,
// so they cannot teach in any other class during the same school year.
const assertNotSelfContainedAdviserElsewhere = async (db, teacherId, syearStart, ownClassId) => {
  const advised = await db.classList.findMany({
    where: {
      class_adviser: teacherId,
      syear_start: syearStart,
      ...(ownClassId ? { NOT: { clist_id: ownClassId } } : {}),
    },
    include: { grade_level: true, section: true, adviser: { select: { fname: true, lname: true } } },
  });
  const blocking = advised.find((c) => isSelfContainedGrade(c.grade_level.grade_level));
  if (blocking) {
    throw conflict(
      `${blocking.adviser.fname} ${blocking.adviser.lname} is class adviser of ${describeClass(blocking)} and handles all its subjects, so they cannot be assigned as subject teacher of another class in the same school year`,
    );
  }
};

// Reverse check: a teacher already teaching subjects elsewhere cannot become a K-2 adviser.
const assertNotSubjectTeacherElsewhere = async (db, teacherId, syearStart, ownClassId) => {
  const link = await db.classListSubjectRecord.findFirst({
    where: {
      subject_record: { subject_teacher: teacherId },
      class_list: {
        syear_start: syearStart,
        ...(ownClassId ? { NOT: { clist_id: ownClassId } } : {}),
      },
    },
    include: {
      class_list: { include: { grade_level: true, section: true } },
      subject_record: { include: { teacher: { select: { fname: true, lname: true } } } },
    },
  });
  if (link) {
    const t = link.subject_record.teacher;
    throw conflict(
      `${t.fname} ${t.lname} is already subject teacher of ${describeClass(link.class_list)} and cannot be class adviser of a class that handles all subjects in the same school year`,
    );
  }
};

// Advisers of self-contained grades teach every subject of their class.
const setAdviserAsSubjectTeacher = async (db, classId, adviserId) => {
  const links = await db.classListSubjectRecord.findMany({
    where: { clist_id: classId },
    select: { srecord_id: true },
  });
  if (links.length === 0) return;
  await db.subjectRecord.updateMany({
    where: { srecord_id: { in: links.map((l) => l.srecord_id) } },
    data: { subject_teacher: adviserId },
  });
};

const seedPredefinedSubjectsForClass = async (db, classId, gradeLevelId, curriculumId) => {
  const predefinedSubjects = await db.gradeLevelSubject.findMany({
    where: {
      gl_id: gradeLevelId,
      curriculum: curriculumId,
      subject: {
        deleted_at: null,
      },
    },
    include: {
      subject: {
        select: {
          subject_id: true,
          name: true,
        },
      },
    },
    orderBy: {
      subject: {
        name: "asc",
      },
    },
  });

  if (predefinedSubjects.length === 0) {
    return [];
  }

  const subjectRecords = [];

  for (const predefinedSubject of predefinedSubjects) {
    const subjectRecord = await db.subjectRecord.create({
      data: {
        subject_name: predefinedSubject.subject.name,
        subject_id: predefinedSubject.subject.subject_id,
      },
    });

    subjectRecords.push(subjectRecord);
  }

  await db.classListSubjectRecord.createMany({
    data: subjectRecords.map((subjectRecord) => ({
      clist_id: classId,
      srecord_id: subjectRecord.srecord_id,
    })),
  });

  return subjectRecords;
};

// Replaces a class's subject records with those of its (new) grade level and curriculum.
// Only called for classes without grades, so nothing recorded is lost except teacher assignments.
const reseedClassSubjects = async (db, classId, gradeLevelId, curriculumId) => {
  const oldLinks = await db.classListSubjectRecord.findMany({
    where: { clist_id: classId },
    select: { srecord_id: true },
  });
  await db.subjectRecord.deleteMany({
    where: { srecord_id: { in: oldLinks.map((l) => l.srecord_id) } },
  });
  await seedPredefinedSubjectsForClass(db, classId, gradeLevelId, curriculumId);

  const enrolled = await db.classListStudent.findMany({
    where: { clist_id: classId },
    select: { student_id: true },
  });
  for (const { student_id } of enrolled) {
    await syncStudentIntoClassSubjects(db, classId, student_id);
  }
};

const syncStudentIntoClassSubjects = async (db, classId, studentId) => {
  const classSubjects = await db.classListSubjectRecord.findMany({
    where: { clist_id: classId },
    select: { srecord_id: true },
  });

  if (classSubjects.length === 0) {
    return;
  }

  await db.subjectRecordStudent.createMany({
    data: classSubjects.map((subject) => ({
      srecord_id: subject.srecord_id,
      student_id: studentId,
    })),
    skipDuplicates: true,
  });
};

const removeStudentFromClassSubjects = async (db, classId, studentId) => {
  const classSubjects = await db.classListSubjectRecord.findMany({
    where: { clist_id: classId },
    select: { srecord_id: true },
  });

  const subjectIds = classSubjects.map((subject) => subject.srecord_id);
  if (subjectIds.length === 0) return;

  await db.subjectRecordStudent.deleteMany({
    where: {
      student_id: studentId,
      srecord_id: { in: subjectIds },
    },
  });
};

const assertActiveCurriculum = async (db, curriculumId) => {
  const curriculum = await db.curriculum.findUnique({ where: { curr_id: curriculumId } });
  if (!curriculum) throw httpError(404, "Curriculum not found");
  if (curriculum.curr_status !== "ACTIVE") throw httpError(400, "Curriculum is inactive");
};

const assertCurriculumHasSubjects = async (db, curriculumId, gradeLevelId, prefix) => {
  const count = await db.gradeLevelSubject.count({
    where: { curriculum: curriculumId, gl_id: gradeLevelId, subject: { deleted_at: null } },
  });
  if (count === 0) {
    throw httpError(
      400,
      `${prefix}: this curriculum has no subjects assigned to the selected grade level`,
    );
  }
};

const GRADED_STUDENT_FILTER = {
  OR: [
    { q1_grade: { not: null } },
    { q2_grade: { not: null } },
    { q3_grade: { not: null } },
    { q4_grade: { not: null } },
  ],
};

// True when any student (or only `studentId`) of the class's subjects already has a quarter grade.
const classHasGrades = async (db, classId, studentId) =>
  (await db.subjectRecordStudent.count({
    where: {
      ...(studentId !== undefined && { student_id: studentId }),
      subject_record: { class_lists: { some: { clist_id: classId } } },
      ...GRADED_STUDENT_FILTER,
    },
  })) > 0;

const GRADE_QUARTERS = ["q1_grade", "q2_grade", "q3_grade", "q4_grade"];

const computeAverageAndRemarks = (grades) => {
  const present = grades.filter((g) => g !== undefined && g !== null);
  const avg_grade =
    present.length > 0
      ? Math.round(present.reduce((sum, g) => sum + g, 0) / present.length)
      : null;
  const remarks =
    avg_grade === null ? "IN_PROGRESS" : avg_grade >= 75 ? "PASSED" : "FAILED";
  return { avg_grade, remarks };
};

// Returns null for blank, a valid 0-100 integer, or throws a specific error.
const parseGradeValue = (value, label) => {
  if (value === undefined || value === null) return null;
  if (typeof value === "string" && value.trim() === "") return null;
  const num = typeof value === "number" ? value : Number(value);
  if (!Number.isInteger(num) || num < 0 || num > 100) {
    throw new Error(`${label} grade must be between 0 and 100`);
  }
  return num;
};

const pickQuarters = (record) => ({
  q1_grade: record?.q1_grade ?? null,
  q2_grade: record?.q2_grade ?? null,
  q3_grade: record?.q3_grade ?? null,
  q4_grade: record?.q4_grade ?? null,
});

const quartersChanged = (oldValues, newValues) =>
  GRADE_QUARTERS.some((key) => (oldValues[key] ?? null) !== (newValues[key] ?? null));

const GRADE_IMPORT_TX_OPTIONS = { timeout: 120000, maxWait: 10000 };

const isPrivilegedImporter = (user) =>
  (user?.roles ?? []).some((entry) => ["Admin", "Principal"].includes(entry.role));

const forbidden = () => {
  const error = new Error("Insufficient permissions");
  error.status = 403;
  return error;
};

// Teachers may only touch classes they advise or subjects they teach.
const assertCanAccessSubject = async (srecord_id, user) => {
  if (!user || isPrivilegedImporter(user)) return;
  const subject = await prisma.subjectRecord.findUnique({
    where: { srecord_id },
    select: { subject_teacher: true },
  });
  if (!subject) throw new Error("Subject record not found");
  if (subject.subject_teacher !== user.user_id) throw forbidden();
};

const canAccessClassRecord = (classData, user) =>
  classData.class_adviser === user.user_id ||
  (classData.subject_records ?? []).some(
    (entry) => entry.subject_record?.subject_teacher === user.user_id,
  );

const importNotFound = (what) =>
  new ImportError(
    `${what} not found. It may have been deleted - refresh the page and try again.`,
    404,
  );

const buildGradeFailureLabel = (row) =>
  String(row?.lrn || row?.name || "").trim() || "(blank)";

// Validates one row and returns the quarter grades, or a failure description.
const readRowGrades = (row) => {
  const grades = {};
  for (const [key, label] of [
    ["q1", "Q1"],
    ["q2", "Q2"],
    ["q3", "Q3"],
    ["q4", "Q4"],
  ]) {
    try {
      grades[`${key}_grade`] = parseGradeValue(row?.[key], label);
    } catch {
      return {
        field: label,
        reason: `${label} grade must be a whole number from 0 to 100 (got "${String(row?.[key]).trim()}").`,
      };
    }
  }
  return { grades };
};

/**
 * Validates grade rows for one subject record without writing anything.
 * Row-level problems are collected in `failures`; valid rows become payloads.
 */
const prepareSubjectGradeImport = async (srecord_id, rows, options = {}) => {
  const failures = [];
  const allowedStudentIds = options.allowedStudentIds
    ? new Set(options.allowedStudentIds)
    : null;
  const scopeLabel = options.scopeLabel ?? "this subject";
  const candidates = [];
  const firstRowByLrn = new Map();

  for (const row of rows) {
    const lrn = row?.lrn ? String(row.lrn).trim() : "";
    const identifier = buildGradeFailureLabel(row);
    const base = { row: row?.rowNumber, sheet: row?.sheet, identifier };

    if (!lrn) {
      failures.push(
        createFailure({ ...base, field: "LRN Number", reason: "LRN Number is required." }),
      );
      continue;
    }
    const lrnProblem = describeLrnProblem(lrn);
    if (lrnProblem) {
      failures.push(createFailure({ ...base, field: "LRN Number", reason: lrnProblem }));
      continue;
    }

    const parsed = readRowGrades(row);
    if (!parsed.grades) {
      failures.push(createFailure({ ...base, field: parsed.field, reason: parsed.reason }));
      continue;
    }

    if (firstRowByLrn.has(lrn)) {
      failures.push(
        createFailure({
          ...base,
          field: "LRN Number",
          reason: `Duplicate LRN for this subject (first used on row ${firstRowByLrn.get(lrn)}).`,
        }),
      );
      continue;
    }
    firstRowByLrn.set(lrn, row?.rowNumber);

    candidates.push({ lrn, base, name: row.name, sex: row.sex, ...parsed.grades });
  }

  const emptyPrepared = {
    srecord_id,
    createPayloads: [],
    updatePayloads: [],
    auditPayloads: [],
    touchedStudentIds: new Set(),
    counts: { added: 0, replaced: 0, unchanged: 0 },
    failures,
  };

  if (candidates.length === 0) return emptyPrepared;

  const students = await prisma.student.findMany({
    where: { lrn_number: { in: candidates.map((row) => row.lrn) } },
    select: { student_id: true, lrn_number: true, fname: true, lname: true, sex: true },
    orderBy: { syear_start: "asc" },
  });
  // The same LRN can exist for several school years: prefer the record in scope, else the latest year.
  const studentIdByLrn = new Map();
  for (const student of students) {
    const key = String(student.lrn_number);
    if (allowedStudentIds && studentIdByLrn.has(key) && !allowedStudentIds.has(student.student_id)) {
      continue;
    }
    studentIdByLrn.set(key, student.student_id);
  }

  const existingRecords = await prisma.subjectRecordStudent.findMany({
    where: {
      srecord_id,
      student_id: { in: students.map((student) => student.student_id) },
    },
    select: {
      srs_id: true,
      student_id: true,
      q1_grade: true,
      q2_grade: true,
      q3_grade: true,
      q4_grade: true,
      avg_grade: true,
      remarks: true,
    },
  });
  const existingRecordByStudentId = new Map(
    existingRecords.map((record) => [record.student_id, record]),
  );

  const prepared = emptyPrepared;
  const studentById = new Map(students.map((student) => [student.student_id, student]));

  for (const row of candidates) {
    const student_id = studentIdByLrn.get(row.lrn);
    if (!student_id) {
      failures.push(
        createFailure({
          ...row.base,
          field: "LRN Number",
          reason: `LRN ${row.lrn} was not found in the system. Check the number or add the student first.`,
        }),
      );
      continue;
    }
    if (allowedStudentIds && !allowedStudentIds.has(student_id)) {
      failures.push(
        createFailure({
          ...row.base,
          field: "LRN Number",
          reason: `Student is not enrolled in ${scopeLabel}.`,
        }),
      );
      continue;
    }

    const mismatch = describeIdentityMismatch(studentById.get(student_id), row);
    if (mismatch) {
      failures.push(createFailure({ ...row.base, ...mismatch }));
      continue;
    }

    // A blank cell means "no change"; only explicit values overwrite stored grades.
    const hasExplicitGrade = GRADE_QUARTERS.some((key) => row[key] !== null);
    if (!hasExplicitGrade) {
      prepared.counts.unchanged += 1;
      continue;
    }

    const existingRecord = existingRecordByStudentId.get(student_id);
    const merged = {};
    for (const key of GRADE_QUARTERS) {
      merged[key] = row[key] ?? existingRecord?.[key] ?? null;
    }
    const grades = GRADE_QUARTERS.map((key) => merged[key]).filter(
      (grade) => grade !== null,
    );
    const avg_grade =
      grades.length > 0
        ? Math.round(grades.reduce((sum, grade) => sum + grade, 0) / grades.length)
        : null;
    const remarks =
      avg_grade === null ? "IN_PROGRESS" : avg_grade >= 75 ? "PASSED" : "FAILED";

    const payload = { ...merged, avg_grade, remarks };

    prepared.touchedStudentIds.add(student_id);

    if (existingRecord) {
      const isUnchanged =
        existingRecord.q1_grade === payload.q1_grade &&
        existingRecord.q2_grade === payload.q2_grade &&
        existingRecord.q3_grade === payload.q3_grade &&
        existingRecord.q4_grade === payload.q4_grade &&
        existingRecord.avg_grade === payload.avg_grade &&
        existingRecord.remarks === payload.remarks;

      if (isUnchanged) {
        prepared.counts.unchanged += 1;
        continue;
      }

      prepared.updatePayloads.push({ srs_id: existingRecord.srs_id, data: payload });
      const oldQuarters = pickQuarters(existingRecord);
      const newQuarters = pickQuarters(payload);
      if (quartersChanged(oldQuarters, newQuarters)) {
        prepared.auditPayloads.push({
          srecord_id,
          student_id,
          changed_by: options.changedBy ?? null,
          source: "import",
          old_values: oldQuarters,
          new_values: newQuarters,
        });
      }
      prepared.counts.replaced += 1;
    } else {
      prepared.createPayloads.push({ srecord_id, student_id, ...payload });
      const newQuarters = pickQuarters(payload);
      if (quartersChanged(pickQuarters(null), newQuarters)) {
        prepared.auditPayloads.push({
          srecord_id,
          student_id,
          changed_by: options.changedBy ?? null,
          source: "import",
          old_values: pickQuarters(null),
          new_values: newQuarters,
        });
      }
      prepared.counts.added += 1;
    }
  }

  return prepared;
};

const GRADE_UPDATE_CHUNK_SIZE = 500;

const applySubjectGradeImport = async (tx, prepared) => {
  if (prepared.createPayloads.length > 0) {
    await tx.subjectRecordStudent.createMany({
      data: prepared.createPayloads,
      skipDuplicates: true,
    });
  }

  if (prepared.updatePayloads.length > 0) {
    // One UPDATE ... FROM (VALUES ...) per chunk instead of one query per row:
    // large imports (40+ students x 8 subjects) otherwise outlast the transaction.
    for (let i = 0; i < prepared.updatePayloads.length; i += GRADE_UPDATE_CHUNK_SIZE) {
      const chunk = prepared.updatePayloads.slice(i, i + GRADE_UPDATE_CHUNK_SIZE);
      const values = Prisma.join(
        chunk.map(
          ({ srs_id, data }) =>
            Prisma.sql`(${srs_id}::int, ${data.q1_grade}::int, ${data.q2_grade}::int, ${data.q3_grade}::int, ${data.q4_grade}::int, ${data.avg_grade}::int, ${data.remarks}::"SubjectRemarks")`,
        ),
      );
      await tx.$executeRaw`
        UPDATE "subject_record_students" AS t
        SET q1_grade = v.q1, q2_grade = v.q2, q3_grade = v.q3, q4_grade = v.q4,
            avg_grade = v.avg, remarks = v.remarks
        FROM (VALUES ${values}) AS v(srs_id, q1, q2, q3, q4, avg, remarks)
        WHERE t.srs_id = v.srs_id`;
    }
  }

  if (prepared.auditPayloads.length > 0) {
    await tx.gradeAuditLog.createMany({ data: prepared.auditPayloads });
  }
};

const sumCounts = (list) =>
  list.reduce(
    (acc, counts) => ({
      added: acc.added + counts.added,
      replaced: acc.replaced + counts.replaced,
      unchanged: acc.unchanged + counts.unchanged,
    }),
    { added: 0, replaced: 0, unchanged: 0 },
  );

const fetchImportedGradeRecords = (preparedList) => {
  const where = preparedList
    .filter((prepared) => prepared.touchedStudentIds.size > 0)
    .map((prepared) => ({
      srecord_id: prepared.srecord_id,
      student_id: { in: [...prepared.touchedStudentIds] },
    }));

  if (where.length === 0) return Promise.resolve([]);

  return prisma.subjectRecordStudent.findMany({
    where: { OR: where },
    include: { student: true, subject_record: true },
    orderBy: [{ srecord_id: "asc" }, { student_id: "asc" }],
  });
};

const ATTENDANCE_SHEET_NAME = "Attendance";
const GRADES_SHEET_NAME = "Grades";

const ATTENDANCE_MONTHS = ['Jun', 'Jul', 'Aug', 'Sept', 'Oct', 'Nov', 'Dec', 'Jan', 'Feb', 'Mar'];
const CALENDAR_MONTH_TO_ENUM = {
  0: 'Jan',
  1: 'Feb',
  2: 'Mar',
  5: 'Jun',
  6: 'Jul',
  7: 'Aug',
  8: 'Sept',
  9: 'Oct',
  10: 'Nov',
  11: 'Dec',
};

const parseAttendanceDate = (value) => {
  const input = String(value ?? "").trim();
  if (!input) return null;

  let year;
  let month;
  let day;

  let match = input.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (match) {
    year = Number.parseInt(match[1], 10);
    month = Number.parseInt(match[2], 10);
    day = Number.parseInt(match[3], 10);
  } else {
    match = input.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
    if (!match) return null;

    month = Number.parseInt(match[1], 10);
    day = Number.parseInt(match[2], 10);
    year = Number.parseInt(match[3], 10);
  }

  const parsed = new Date(Date.UTC(year, month - 1, day));
  if (
    Number.isNaN(parsed.getTime()) ||
    parsed.getUTCFullYear() !== year ||
    parsed.getUTCMonth() !== month - 1 ||
    parsed.getUTCDate() !== day
  ) {
    return null;
  }

  return parsed;
};

const normalizeAttendanceStatus = (value) => {
  const normalized = String(value ?? "").trim().toLowerCase();

  if (!normalized) return "Absent";
  if (['present', 'p', '1', 'yes'].includes(normalized)) return "Present";
  if (['absent', 'a', '0', 'no'].includes(normalized)) return "Absent";

  throw new Error(`Invalid attendance status: ${value}`);
};

const normalizeAttendanceStudentName = (value) => {
  const suffixes = new Set(['jr', 'sr', 'ii', 'iii', 'iv']);

  return String(value ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9,\s]/g, " ")
    .replace(/,/g, " ")
    .split(/\s+/)
    .filter((token) => token && token.length > 1 && !suffixes.has(token))
    .join(" ");
};

const buildAttendanceNameKeys = (student) => {
  const keys = new Set();
  const firstLast = normalizeAttendanceStudentName(`${student.fname} ${student.lname}`);
  const lastFirst = normalizeAttendanceStudentName(`${student.lname}, ${student.fname}`);
  const lastFirstNoComma = normalizeAttendanceStudentName(`${student.lname} ${student.fname}`);

  if (firstLast) keys.add(firstLast);
  if (lastFirst) keys.add(lastFirst);
  if (lastFirstNoComma) keys.add(lastFirstNoComma);

  return [...keys];
};

const loadClassForImport = async (classId, user) => {
  const classData = await prisma.classList.findUnique({
    where: { clist_id: classId },
    select: {
      clist_id: true,
      gl_id: true,
      class_adviser: true,
      syear_start: true,
      syear_end: true,
      grade_level: { select: { grade_level: true } },
    },
  });
  if (!classData) throw importNotFound("Class");

  if (user && !isPrivilegedImporter(user) && classData.class_adviser !== user.user_id) {
    throw new ImportError(
      "You can only import into classes you advise. Ask the class adviser, an Admin or the Principal to upload this file.",
      403,
    );
  }
  return classData;
};

const loadClassStudentsForImport = (classId) =>
  prisma.student.findMany({
    where: { class_lists: { some: { clist_id: classId } } },
    select: { student_id: true, fname: true, lname: true, lrn_number: true, sex: true },
  });

const buildNameLookup = (students, valueOf) => {
  const lookup = new Map();
  students.forEach((student) => {
    buildAttendanceNameKeys(student).forEach((key) => {
      const existing = lookup.get(key);
      if (existing !== undefined && existing !== valueOf(student)) {
        lookup.set(key, null);
        return;
      }
      if (!lookup.has(key)) lookup.set(key, valueOf(student));
    });
  });
  return lookup;
};

/**
 * Validates class workbook grade rows and groups them per subject.
 * Nothing is written; the caller applies the prepared groups in a transaction.
 */
const prepareClassGradeImport = async (classId, rows, changedBy) => {
  const classSubjects = await prisma.classListSubjectRecord.findMany({
    where: { clist_id: classId },
    include: { subject_record: { select: { srecord_id: true, subject_name: true } } },
  });

  if (classSubjects.length === 0) {
    throw new ImportError(
      "This class has no subjects yet. Add subjects to the class (Subjects tab) and then import the grades.",
      400,
    );
  }

  const subjectByTitle = new Map(
    classSubjects.map((item) => [
      normalizeSubjectTitle(item.subject_record.subject_name),
      item.subject_record,
    ]),
  );
  const knownTitles = classSubjects.map((item) => item.subject_record.subject_name);

  const classStudents = await loadClassStudentsForImport(classId);
  const allowedStudentIds = classStudents.map((student) => student.student_id);
  const allowedLrns = new Set(
    classStudents.map((s) => String(s.lrn_number ?? "").trim()).filter(Boolean),
  );
  const lrnByName = buildNameLookup(classStudents, (student) => student.lrn_number);
  const classStudentByLrn = new Map(
    classStudents.map((student) => [String(student.lrn_number ?? "").trim(), student]),
  );
  // The adviser sheet yields one row per subject: report each sheet row's mismatch once.
  const mismatchedRows = new Set();

  const failures = [];
  const unknownSubjects = new Set();
  const rowsBySubjectId = new Map();

  for (const rawRow of rows) {
    const row = {
      ...rawRow,
      subject_title: String(rawRow?.subject_title ?? "").trim(),
      lrn: String(rawRow?.lrn ?? "").trim(),
      name: String(rawRow?.name ?? "").trim(),
      sheet: rawRow?.sheet ?? GRADES_SHEET_NAME,
    };
    if (!row.subject_title && !row.lrn && !row.name) continue;
    const identifier = row.lrn || row.name || "(blank)";
    const base = { row: row.rowNumber, sheet: row.sheet, identifier };

    if (!row.subject_title) {
      failures.push(
        createFailure({
          ...base,
          field: "Subject",
          reason: "Subject title is missing for this row.",
        }),
      );
      continue;
    }

    const subjectRecord = subjectByTitle.get(normalizeSubjectTitle(row.subject_title));
    if (!subjectRecord) {
      const key = normalizeSubjectTitle(row.subject_title);
      if (!unknownSubjects.has(key)) {
        unknownSubjects.add(key);
        failures.push(
          createFailure({
            row: row.headerRow ?? row.rowNumber,
            sheet: row.sheet,
            identifier: row.subject_title,
            field: "Subject",
            reason: `Subject "${row.subject_title}" is not part of this class, so its grades were skipped. Rename the column to match one of: ${knownTitles.join(", ")}.`,
          }),
        );
      }
      continue;
    }

    if (!row.lrn && !row.name) {
      failures.push(
        createFailure({
          ...base,
          field: "LRN Number",
          reason: "LRN Number is required (or a Student Name that matches a student in this class).",
        }),
      );
      continue;
    }

    let resolvedLrn = row.lrn;
    if (!resolvedLrn) {
      const byName = lrnByName.get(normalizeAttendanceStudentName(row.name));
      if (byName === null) {
        failures.push(
          createFailure({
            ...base,
            field: "Student Name",
            reason: "Student name matches more than one student in this class. Add the LRN Number to this row.",
          }),
        );
        continue;
      }
      if (!byName) {
        failures.push(
          createFailure({
            ...base,
            field: "Student Name",
            reason: "No student with this name is enrolled in this class. Add the LRN Number or fix the name.",
          }),
        );
        continue;
      }
      resolvedLrn = byName;
    }

    const lrnProblem = describeLrnProblem(resolvedLrn);
    if (lrnProblem) {
      failures.push(createFailure({ ...base, field: "LRN Number", reason: lrnProblem }));
      continue;
    }

    if (!allowedLrns.has(String(resolvedLrn).trim())) {
      failures.push(
        createFailure({
          ...base,
          field: "LRN Number",
          reason: "Student is not enrolled in this class.",
        }),
      );
      continue;
    }

    // A name-resolved row already matched by name; only its sex still needs checking.
    const mismatch = describeIdentityMismatch(classStudentByLrn.get(String(resolvedLrn).trim()), {
      name: row.lrn ? row.name : "",
      sex: row.sex,
    });
    if (mismatch) {
      if (!mismatchedRows.has(row.rowNumber)) {
        mismatchedRows.add(row.rowNumber);
        failures.push(createFailure({ ...base, ...mismatch }));
      }
      continue;
    }

    const existingRows = rowsBySubjectId.get(subjectRecord.srecord_id) ?? [];
    existingRows.push({ ...row, lrn: resolvedLrn });
    rowsBySubjectId.set(subjectRecord.srecord_id, existingRows);
  }

  const subjectNameById = new Map(
    classSubjects.map((item) => [item.subject_record.srecord_id, item.subject_record.subject_name]),
  );
  const preparedList = [];
  for (const [srecord_id, subjectRows] of rowsBySubjectId.entries()) {
    const prepared = await prepareSubjectGradeImport(srecord_id, subjectRows, {
      allowedStudentIds,
      changedBy,
      scopeLabel: "this class",
    });
    prepared.failures = prepared.failures.map((failure) => ({
      ...failure,
      reason: `${subjectNameById.get(srecord_id)}: ${failure.reason}`,
    }));
    failures.push(...prepared.failures);
    preparedList.push(prepared);
  }

  return {
    preparedList,
    counts: sumCounts(preparedList.map((prepared) => prepared.counts)),
    failures,
  };
};

const ATTENDANCE_DAYS_PER_MONTH = 22;

/**
 * Validates attendance rows for a class without writing anything.
 */
const prepareAttendanceImport = async (rows, classId) => {
  if (!classId) {
    throw new ImportError(
      "Attendance can only be imported into a class. Open the class and upload the file from there.",
      400,
    );
  }

  const classStudents = await loadClassStudentsForImport(classId);
  const studentIdByLrn = new Map(
    classStudents
      .filter((student) => student.lrn_number)
      .map((student) => [String(student.lrn_number), student.student_id]),
  );
  const studentIdByName = buildNameLookup(classStudents, (student) => student.student_id);
  const studentById = new Map(classStudents.map((student) => [student.student_id, student]));

  const existingRecords =
    classStudents.length === 0
      ? []
      : await prisma.attendanceRecord.findMany({
          where: {
            student_id: { in: classStudents.map((student) => student.student_id) },
            month: { in: ATTENDANCE_MONTHS },
          },
          select: {
            attendance_id: true,
            student_id: true,
            month: true,
            school_days: true,
            days_present: true,
            days_absent: true,
          },
        });
  const existingByKey = new Map(
    existingRecords.map((record) => [`${record.student_id}:${record.month}`, record]),
  );

  const failures = [];
  const warnings = [];
  const createPayloads = [];
  const updatePayloads = [];
  const touchedStudentIds = new Set();
  const counts = { added: 0, replaced: 0, unchanged: 0 };
  const firstRowByStudentId = new Map();
  let aprilIgnored = false;

  for (const row of rows) {
    const lrn = String(row?.lrn ?? "").trim();
    const name = String(row?.name ?? "").trim();
    const identifier = lrn || name || "(blank)";
    const base = { row: row.rowNumber, sheet: row.sheet ?? ATTENDANCE_SHEET_NAME, identifier };

    if (!lrn && !name) {
      failures.push(
        createFailure({ ...base, field: "LRN Number", reason: "LRN Number is required." }),
      );
      continue;
    }

    const lrnProblem = describeLrnProblem(lrn);
    if (lrnProblem) {
      failures.push(createFailure({ ...base, field: "LRN Number", reason: lrnProblem }));
      continue;
    }

    const studentId = lrn
      ? studentIdByLrn.get(lrn)
      : studentIdByName.get(normalizeAttendanceStudentName(name));

    if (studentId === null) {
      failures.push(
        createFailure({
          ...base,
          field: "Student Name",
          reason: "Student name matches more than one student in this class. Add the LRN Number to this row.",
        }),
      );
      continue;
    }
    if (!studentId) {
      failures.push(
        createFailure({
          ...base,
          field: lrn ? "LRN Number" : "Student Name",
          reason: lrn
            ? `LRN ${lrn} is not enrolled in this class.`
            : "No student with this name is enrolled in this class.",
        }),
      );
      continue;
    }

    const mismatch = describeIdentityMismatch(studentById.get(studentId), {
      name: lrn ? name : "",
      sex: row.sex,
    });
    if (mismatch) {
      failures.push(createFailure({ ...base, ...mismatch }));
      continue;
    }

    if (firstRowByStudentId.has(studentId)) {
      failures.push(
        createFailure({
          ...base,
          field: "LRN Number",
          reason: `Duplicate student in this sheet (first used on row ${firstRowByStudentId.get(studentId)}).`,
        }),
      );
      continue;
    }

    const absences = row.absences ?? {};
    if (absences.Apr !== undefined && String(absences.Apr).trim() !== "") {
      aprilIgnored = true;
    }

    const monthEntries = [];
    let rowFailure = null;

    for (const month of ATTENDANCE_MONTHS) {
      if (absences[month] === undefined) continue;
      const rawValue = String(absences[month]).trim();
      if (rawValue === "") continue;

      if (!/^\d+$/.test(rawValue)) {
        rowFailure = {
          field: month,
          reason: `Absences for ${month} must be a whole number of days (got "${rawValue}"). Leave the cell blank if there is no data.`,
        };
        break;
      }

      const daysAbsent = Number.parseInt(rawValue, 10);
      if (daysAbsent > ATTENDANCE_DAYS_PER_MONTH) {
        rowFailure = {
          field: month,
          reason: `Absences for ${month} (${daysAbsent}) cannot exceed the ${ATTENDANCE_DAYS_PER_MONTH} school days in a month.`,
        };
        break;
      }

      monthEntries.push({
        month,
        school_days: ATTENDANCE_DAYS_PER_MONTH,
        days_present: ATTENDANCE_DAYS_PER_MONTH - daysAbsent,
        days_absent: daysAbsent,
      });
    }

    if (rowFailure) {
      failures.push(createFailure({ ...base, ...rowFailure }));
      continue;
    }

    if (monthEntries.length === 0) {
      failures.push(
        createFailure({
          ...base,
          reason: "No attendance values found in any month column for this student.",
        }),
      );
      continue;
    }

    firstRowByStudentId.set(studentId, row.rowNumber);
    touchedStudentIds.add(studentId);

    let rowAdded = false;
    let rowChanged = false;
    for (const entry of monthEntries) {
      const existing = existingByKey.get(`${studentId}:${entry.month}`);
      const { month, ...data } = entry;
      if (!existing) {
        createPayloads.push({ student_id: studentId, month, ...data });
        rowAdded = true;
        continue;
      }
      if (
        existing.school_days === data.school_days &&
        existing.days_present === data.days_present &&
        existing.days_absent === data.days_absent
      ) {
        continue;
      }
      updatePayloads.push({ attendance_id: existing.attendance_id, data });
      rowChanged = true;
    }

    if (rowChanged) counts.replaced += 1;
    else if (rowAdded) counts.added += 1;
    else counts.unchanged += 1;
  }

  if (aprilIgnored) {
    warnings.push(
      "April is a summer break month. April attendance values were ignored.",
    );
  }

  return { createPayloads, updatePayloads, touchedStudentIds, counts, failures, warnings };
};

const applyAttendanceImport = async (tx, prepared) => {
  if (prepared.createPayloads.length > 0) {
    await tx.attendanceRecord.createMany({ data: prepared.createPayloads });
  }
  for (const update of prepared.updatePayloads) {
    await tx.attendanceRecord.update({
      where: { attendance_id: update.attendance_id },
      data: update.data,
    });
  }
};

const fetchImportedAttendanceRecords = (touchedStudentIds) => {
  if (touchedStudentIds.size === 0) return Promise.resolve([]);
  return prisma.attendanceRecord.findMany({
    where: {
      student_id: { in: [...touchedStudentIds] },
      month: { in: ATTENDANCE_MONTHS },
    },
    orderBy: [{ student_id: "asc" }, { attendance_id: "asc" }],
  });
};

const classesService = {
  async getAllClasses({ page, limit, school_year, grade_level, user }) {
    const skip = (parseInt(page) - 1) * clampLimit(limit);
    const take = clampLimit(limit);

    const where = {};
    if (school_year) {
      where.syear_start = parseInt(school_year);
    }
    if (grade_level) {
      where.gl_id = parseInt(grade_level);
    }

    // Teachers only see classes they advise or teach a subject in
    if (user && !isPrivilegedImporter(user)) {
      where.OR = [
        { class_adviser: user.user_id },
        { subject_records: { some: { subject_record: { subject_teacher: user.user_id } } } },
      ];
    }

    // Restriction for Principals: only see classes they created
    const userRoles = user?.roles?.map(r => r.role) || [];
    if (userRoles.includes('Principal') && !userRoles.includes('Admin')) {
      where.created_by = user.user_id;
    }

    const [classes, total] = await Promise.all([
      prisma.classList.findMany({
        where,
        skip,
        take,
        include: {
          grade_level: true,
          section: true,
          curriculum_ref: true,
          adviser: {
            select: { user_id: true, fname: true, lname: true },
          },
          _count: {
            select: { students: true },
          },
        },
        orderBy: [
          { grade_level: { gl_id: "asc" } },
          { section: { section_name: "asc" } },
          { syear_start: "desc" },
        ],
      }),
      prisma.classList.count({ where }),
    ]);

    // One query flags which classes already have quarter grades (cannot be deleted).
    const gradedLinks = await prisma.classListSubjectRecord.findMany({
      where: {
        clist_id: { in: classes.map((c) => c.clist_id) },
        subject_record: { students: { some: GRADED_STUDENT_FILTER } },
      },
      select: { clist_id: true },
      distinct: ["clist_id"],
    });
    const gradedClassIds = new Set(gradedLinks.map((l) => l.clist_id));

    const classesWithGradeFlag = classes.map((c) => ({
      ...c,
      has_grades: gradedClassIds.has(c.clist_id),
    }));

    return {
      classes: classesWithGradeFlag,
      pagination: {
        total,
        page: parseInt(page),
        limit: clampLimit(limit),
        totalPages: Math.ceil(total / clampLimit(limit)),
      },
    };
  },

  async getTeacherClasses(teacherId) {
    const classes = await prisma.classList.findMany({
      where: { class_adviser: teacherId },
      include: {
        grade_level: true,
        section: true,
        curriculum_ref: true,
        adviser: {
          select: { user_id: true, fname: true, lname: true },
        },
        _count: {
          select: { students: true },
        },
      },
      orderBy: [
        { grade_level: { gl_id: "asc" } },
        { section: { section_name: "asc" } },
        { syear_start: "desc" },
      ],
    });

    return classes;
  },

  async getTeacherSubjects(teacherId) {
    return prisma.subjectRecord.findMany({
      where: { subject_teacher: teacherId },
      include: {
        teacher: {
          select: { user_id: true, fname: true, lname: true },
        },
        students: {
          select: { srs_id: true },
        },
        class_lists: {
          include: {
            class_list: {
              include: {
                grade_level: true,
                section: true,
              },
            },
          },
        },
      },
    });
  },

  async getAllSections(filters = {}) {
    const where = {};
    if (filters.gl_id !== undefined && filters.gl_id !== null) {
      where.gl_id = filters.gl_id;
    }
    return prisma.section.findMany({
      where,
      orderBy: [{ gl_id: "asc" }, { section_name: "asc" }],
      include: {
        grade_level: { select: { gl_id: true, grade_level: true } },
      },
    });
  },

  async getAllGradeLevels() {
    return prisma.gradeLevel.findMany({
      orderBy: { gl_id: "asc" },
    });
  },

  async createSection(data) {
    const { gl_id, section_name } = await validateSectionInput(data);

    return withNameLock(prisma, SECTION_NAME_LOCK, async (tx) => {
      await ensureSectionNameAvailable(tx, section_name);
      return tx.section.create({
        data: { gl_id, section_name },
        include: {
          grade_level: { select: { gl_id: true, grade_level: true } },
        },
      });
    });
  },

  async deleteSection(sectionId) {
    await findOrThrow(
      () => prisma.section.findUnique({ where: { section_id: sectionId } }),
      "Section not found",
    );

    const checkUsage = await prisma.classList.findFirst({
      where: { section_id: sectionId },
    });

    if (checkUsage) {
      throw new Error("Cannot delete section: It is currently assigned to a class.");
    }

    await prisma.section.delete({ where: { section_id: sectionId } });
    return true;
  },

  async getClassById(classId, user) {
    const classData = await prisma.classList.findUnique({
      where: { clist_id: classId },
      include: {
        grade_level: true,
        section: true,
        curriculum_ref: true,
        adviser: {
          select: { user_id: true, fname: true, lname: true },
        },
        students: {
          include: {
            student: true,
          },
          orderBy: {
            student: { lname: "asc" },
          },
        },
        subject_records: {
          include: {
            subject_record: {
              include: {
                days: true,
                teacher: {
                  select: { user_id: true, fname: true, lname: true },
                },
                students: {
                  include: { student: true },
                  orderBy: {
                    student: { lname: "asc" },
                  },
                },
              },
            },
          },
          orderBy: {
            subject_record: { subject_name: "asc" },
          },
        },
      },
    });

    if (!classData) throw new Error("Class not found");

    if (user && !isPrivilegedImporter(user) && !canAccessClassRecord(classData, user)) {
      throw forbidden();
    }

    return {
      ...classData,
      subject_records: classData.subject_records.map((entry) => ({
        ...entry,
        subject_record: withSchedule(entry.subject_record),
      })),
    };
  },

  async createClass(classData) {
    const { created_by } = classData;
    // Route validators accept numeric strings; Prisma needs real integers.
    const gl_id = Number(classData.gl_id);
    const section_id = Number(classData.section_id);
    const syear_start = Number(classData.syear_start);
    const syear_end = Number(classData.syear_end);
    const curriculum = Number(classData.curriculum);
    if (!Number.isInteger(curriculum)) {
      throw httpError(400, "Curriculum is required");
    }
    await assertActiveCurriculum(prisma, curriculum);
    await assertCurriculumHasSubjects(prisma, curriculum, gl_id, "Class creation is not possible");
    if (syear_start < new Date().getFullYear()) {
      throw httpError(400, "School year start cannot be earlier than the current year");
    }
    const class_adviser =
      classData.class_adviser === undefined || classData.class_adviser === null
        ? classData.class_adviser
        : Number(classData.class_adviser);

    const gradeLevel = await findOrThrow(
      () => prisma.gradeLevel.findUnique({ where: { gl_id } }),
      "Grade level not found",
    );

    const section = await findOrThrow(
      () => prisma.section.findUnique({ where: { section_id } }),
      "Section not found",
    );
    await assertSectionMatchesGrade(section, gl_id);

    if (class_adviser === undefined || class_adviser === null) {
      throw new Error("Class adviser is required");
    }

    await assertActiveUser(prisma, class_adviser, "Adviser");
    await assertAdviserFree(prisma, class_adviser, syear_start);
    if (isSelfContainedGrade(gradeLevel.grade_level)) {
      await assertNotSubjectTeacherElsewhere(prisma, class_adviser, syear_start);
    }

    const existingClass = await prisma.classList.findFirst({
      where: { gl_id, section_id, syear_start },
    });
    if (existingClass) {
      throw new Error(
        "A class with this grade level and section already exists for this school year",
      );
    }

    return prisma.$transaction(
      async (tx) => {
        const createdClass = await tx.classList.create({
          data: {
            gl_id,
            section_id,
            class_adviser,
            created_by,
            syear_start,
            syear_end,
            curriculum,
          },
          include: {
            grade_level: true,
            section: true,
            curriculum_ref: true,
            adviser: { select: { user_id: true, fname: true, lname: true } },
          },
        });

        await seedPredefinedSubjectsForClass(tx, createdClass.clist_id, gl_id, curriculum);
        if (isSelfContainedGrade(gradeLevel.grade_level)) {
          await setAdviserAsSubjectTeacher(tx, createdClass.clist_id, class_adviser);
        }

        return createdClass;
      },
      {
        maxWait: 10000,
        timeout: 20000,
      },
    );
  },

  async updateClass(classId, updateData = {}) {
    const current = await findOrThrow(
      () =>
        prisma.classList.findUnique({
          where: { clist_id: classId },
          include: { _count: { select: { students: true } }, curriculum_ref: true },
        }),
      "Class not found",
    );

    if (current.curriculum_ref.curr_status !== "ACTIVE") {
      throw httpError(400, "This class cannot be edited because its curriculum is inactive");
    }

    const data = {};
    for (const field of UPDATABLE_CLASS_FIELDS) {
      if (updateData[field] !== undefined) {
        // Route validators accept numeric strings; Prisma needs real integers.
        data[field] = Number(updateData[field]);
      }
    }

    const nextGlId = data.gl_id ?? current.gl_id;
    const nextSectionId = data.section_id ?? current.section_id;
    const nextAdviser = data.class_adviser ?? current.class_adviser;
    const nextYearStart = data.syear_start ?? current.syear_start;

    const changesClassDetails = ["gl_id", "section_id", "syear_start", "class_adviser", "curriculum"].some(
      (field) => data[field] !== undefined && data[field] !== current[field],
    );
    if (changesClassDetails && (await classHasGrades(prisma, classId))) {
      throw httpError(
        400,
        "Cannot edit grade level, section, school year, adviser or curriculum of a class that already has grades",
      );
    }

    if (
      data.syear_start !== undefined &&
      data.syear_start !== current.syear_start &&
      data.syear_start < new Date().getFullYear()
    ) {
      throw httpError(400, "School year start cannot be earlier than the current year");
    }

    const swapsSubjects =
      (data.curriculum !== undefined && data.curriculum !== current.curriculum) ||
      (data.gl_id !== undefined && data.gl_id !== current.gl_id);
    if (data.curriculum !== undefined && data.curriculum !== current.curriculum) {
      await assertActiveCurriculum(prisma, data.curriculum);
    }
    if (swapsSubjects) {
      await assertCurriculumHasSubjects(
        prisma,
        data.curriculum ?? current.curriculum,
        nextGlId,
        "Cannot change the curriculum or grade level",
      );
    }

    if (data.gl_id !== undefined && data.gl_id !== current.gl_id) {
      if (current._count.students > 0) {
        throw httpError(
          400,
          "Cannot change grade level of a class that has enrolled students",
        );
      }
      await findOrThrow(
        () => prisma.gradeLevel.findUnique({ where: { gl_id: data.gl_id } }),
        "Grade level not found",
      );
    }

    if (data.gl_id !== undefined || data.section_id !== undefined) {
      const section = await findOrThrow(
        () => prisma.section.findUnique({ where: { section_id: nextSectionId } }),
        "Section not found",
      );
      await assertSectionMatchesGrade(section, nextGlId);

      const duplicate = await prisma.classList.findFirst({
        where: {
          gl_id: nextGlId,
          section_id: nextSectionId,
          syear_start: nextYearStart,
          NOT: { clist_id: classId },
        },
      });
      if (duplicate) {
        throw new Error(
          "A class with this grade level and section already exists for this school year",
        );
      }
    }

    if (data.class_adviser !== undefined || data.syear_start !== undefined) {
      if (data.class_adviser !== undefined && data.class_adviser !== current.class_adviser) {
        await assertActiveUser(prisma, nextAdviser, "Adviser");
      }
      await assertAdviserFree(prisma, nextAdviser, nextYearStart, classId);
      const nextGrade = await prisma.gradeLevel.findUnique({ where: { gl_id: nextGlId } });
      if (isSelfContainedGrade(nextGrade?.grade_level)) {
        await assertNotSubjectTeacherElsewhere(prisma, nextAdviser, nextYearStart, classId);
      }
    }

    return prisma.$transaction(async (tx) => {
      const updated = await tx.classList.update({
        where: { clist_id: classId },
        data,
        include: {
          grade_level: true,
          section: true,
          curriculum_ref: true,
          adviser: { select: { user_id: true, fname: true, lname: true } },
        },
      });
      if (swapsSubjects) {
        await reseedClassSubjects(tx, classId, updated.gl_id, updated.curriculum);
      }
      if (
        (swapsSubjects || (data.class_adviser !== undefined && data.class_adviser !== current.class_adviser)) &&
        isSelfContainedGrade(updated.grade_level.grade_level)
      ) {
        await setAdviserAsSubjectTeacher(tx, classId, updated.class_adviser);
      }
      return updated;
    });
  },

  async deleteClass(classId) {
    const classData = await findOrThrow(
      () =>
        prisma.classList.findUnique({
          where: { clist_id: classId },
          include: { subject_records: { select: { srecord_id: true } }, curriculum_ref: true },
        }),
      "Class not found",
    );

    if (classData.curriculum_ref.curr_status !== "ACTIVE") {
      throw httpError(400, "This class cannot be deleted because its curriculum is inactive");
    }

    if (await classHasGrades(prisma, classId)) {
      throw httpError(400, "Cannot delete a class that already has grades");
    }

    // Subject records belong to this class alone; remove them with it.
    const srecordIds = classData.subject_records.map((r) => r.srecord_id);
    await prisma.$transaction([
      prisma.classList.delete({ where: { clist_id: classId } }),
      prisma.subjectRecord.deleteMany({
        where: { srecord_id: { in: srecordIds }, class_lists: { none: {} } },
      }),
    ]);
    return true;
  },

  // Subjects assigned to this class's grade level in Manage Subjects that the
  // class does not have yet.
  async getAvailableSubjectsForClass(classId) {
    const classData = await findOrThrow(
      () => prisma.classList.findUnique({ where: { clist_id: classId } }),
      "Class not found",
    );

    return prisma.subject.findMany({
      where: {
        deleted_at: null,
        grade_levels: { some: { gl_id: classData.gl_id, curriculum: classData.curriculum } },
        subject_records: { none: { class_lists: { some: { clist_id: classId } } } },
      },
      select: { subject_id: true, name: true },
      orderBy: { name: "asc" },
    });
  },

  async addSubjectToClass(classId, subjectData) {
    const { subject_teacher } = subjectData;
    const subject_id = parseInt(subjectData.subject_id, 10);

    const classData = await findOrThrow(
      () => prisma.classList.findUnique({ where: { clist_id: classId } }),
      "Class not found",
    );

    const allowed = await prisma.gradeLevelSubject.findFirst({
      where: {
        gl_id: classData.gl_id,
        curriculum: classData.curriculum,
        subject_id,
        subject: { deleted_at: null },
      },
      include: { subject: { select: { name: true } } },
    });
    if (!allowed) {
      throw badRequest("Subject is not assigned to this class's grade level and curriculum");
    }
    const alreadyInClass = await prisma.classListSubjectRecord.findFirst({
      where: { clist_id: classId, subject_record: { subject_id } },
      select: { clsr_id: true },
    });
    if (alreadyInClass) {
      throw conflict("Subject is already in this class");
    }
    const subject_name = allowed.subject.name;

    const classGrade = await prisma.gradeLevel.findUnique({
      where: { gl_id: classData.gl_id },
    });
    const selfContained = isSelfContainedGrade(classGrade?.grade_level);
    const defaultTeacher = selfContained ? classData.class_adviser : null;

    if (subject_teacher !== undefined && subject_teacher !== null) {
      if (selfContained && subject_teacher !== classData.class_adviser) {
        throw conflict(
          `Subjects of ${classGrade.grade_level} are taught by the class adviser and cannot be assigned to another teacher`,
        );
      }
      // A new subject has no schedule yet; self-contained classes are exempt.
      if (!selfContained) throw badRequest(NEEDS_SCHEDULE_MESSAGE);
      await assertActiveUser(prisma, subject_teacher, "Teacher");
      await assertNotSelfContainedAdviserElsewhere(
        prisma,
        subject_teacher,
        classData.syear_start,
        classId,
      );
    }

    return prisma.$transaction(async (tx) => {
      const subjectRecord = await tx.subjectRecord.create({
        data: {
          subject_name,
          subject_id,
          subject_teacher: subject_teacher ?? defaultTeacher,
        },
      });

      await tx.classListSubjectRecord.create({
        data: { clist_id: classId, srecord_id: subjectRecord.srecord_id },
      });

      const classStudents = await tx.classListStudent.findMany({
        where: { clist_id: classId },
        select: { student_id: true },
      });

      if (classStudents.length > 0) {
        await tx.subjectRecordStudent.createMany({
          data: classStudents.map((classStudent) => ({
            srecord_id: subjectRecord.srecord_id,
            student_id: classStudent.student_id,
          })),
          skipDuplicates: true,
        });
      }

      return subjectRecord;
    });
  },

  async removeSubjectFromClass(classId, srecordId) {
    const link = await prisma.classListSubjectRecord.findFirst({
      where: { clist_id: classId, srecord_id: srecordId },
      select: { clsr_id: true },
    });
    if (!link) throw new Error("Subject not found in this class");

    // Cascades to the class link and the subject's student grade rows.
    await prisma.subjectRecord.delete({ where: { srecord_id: srecordId } });
  },

  async getClassSubjects(classId) {
    await findOrThrow(
      () => prisma.classList.findUnique({ where: { clist_id: classId } }),
      "Class not found",
    );

    const subjects = await prisma.classListSubjectRecord.findMany({
      where: { clist_id: classId },
      include: {
        subject_record: {
          include: {
            days: true,
            teacher: { select: { user_id: true, fname: true, lname: true } },
            students: {
              include: { student: true },
              orderBy: {
                student: { lname: "asc" },
              },
            },
          },
        },
      },
      orderBy: {
        subject_record: { subject_name: "asc" },
      },
    });

    return subjects.map((s) => withSchedule(s.subject_record));
  },

  // Schedule-only view of a class (no student data) for the people who may open the class.
  async getClassSchedule(classId, user) {
    const classData = await findOrThrow(
      () =>
        prisma.classList.findUnique({
          where: { clist_id: classId },
          include: {
            grade_level: true,
            section: true,
            breaks: { orderBy: { time_start: "asc" } },
            subject_records: {
              include: {
                subject_record: {
                  include: {
                    days: true,
                    teacher: { select: { user_id: true, fname: true, lname: true } },
                  },
                },
              },
            },
          },
        }),
      "Class not found",
    );

    if (!isPrivilegedImporter(user) && !canAccessClassRecord(classData, user)) {
      throw forbidden();
    }

    return {
      clist_id: classData.clist_id,
      grade_level: classData.grade_level.grade_level,
      section_name: classData.section.section_name,
      subjects: classData.subject_records.map((entry) => withSchedule(entry.subject_record)),
      breaks: classData.breaks.map(presentBreak),
    };
  },

  // Replaces the class's recess/lunch breaks (empty list clears). Breaks run Mon-Fri.
  async setClassBreaks(classId, input) {
    const breaks = parseBreaks(input?.breaks);
    return withNameLock(prisma, SCHEDULE_LOCK, async (tx) => {
      const classData = await findOrThrow(
        () =>
          tx.classList.findUnique({
            where: { clist_id: classId },
            include: { subject_records: { include: { subject_record: { include: { days: true } } } } },
          }),
        "Class not found",
      );
      for (const b of breaks) {
        for (const entry of classData.subject_records) {
          const other = withSchedule(entry.subject_record);
          if (!other.time_start || other.days.length === 0) continue;
          if (schedulesOverlap(breakSchedule(b), other)) {
            throw conflict(
              `${breakLabel(b.kind)} overlaps with ${other.subject_name} (${other.time_start}-${other.time_end} ${other.days.join("")})`,
            );
          }
        }
      }
      await tx.classBreak.deleteMany({ where: { clist_id: classId } });
      if (breaks.length > 0) {
        await tx.classBreak.createMany({
          data: breaks.map((b) => ({
            clist_id: classId,
            kind: b.kind,
            time_start: toDbTime(b.time_start),
            time_end: toDbTime(b.time_end),
          })),
        });
      }
      return breaks;
    });
  },

  // Teachers who would clash with this subject's schedule if assigned to it, keyed by user_id.
  async getTeacherConflicts(srecordId) {
    await findOrThrow(
      () => prisma.subjectRecord.findUnique({ where: { srecord_id: srecordId } }),
      "Subject not found",
    );
    return loadTeacherConflicts(prisma, srecordId);
  },

  // Sets when a subject meets. Replaces any earlier schedule; refuses clashes inside the same class.
  async setSubjectSchedule(srecordId, input) {
    const schedule = parseSchedule(input);

    // Locked so two simultaneous saves in one class cannot both pass the overlap check.
    const updated = await withNameLock(prisma, SCHEDULE_LOCK, async (tx) => {
      const record = await findOrThrow(
        () =>
          tx.subjectRecord.findUnique({
            where: { srecord_id: srecordId },
            include: {
              class_lists: {
                include: {
                  class_list: {
                    include: {
                      breaks: true,
                      subject_records: { include: { subject_record: { include: { days: true } } } },
                    },
                  },
                },
              },
            },
          }),
        "Subject not found",
      );

      for (const link of record.class_lists) {
        for (const b of link.class_list.breaks) {
          const brk = presentBreak(b);
          if (schedulesOverlap(schedule, breakSchedule(brk))) {
            throw conflict(
              `This schedule overlaps with ${breakLabel(brk.kind)} (${brk.time_start}-${brk.time_end} M-F)`,
            );
          }
        }
      }

      if (record.subject_teacher) {
        const clash = (await loadTeacherConflicts(tx, srecordId, schedule))[record.subject_teacher];
        if (clash) {
          throw conflict(
            `This schedule conflicts with the assigned teacher's other subject ${describeTeacherConflict(clash)}`,
          );
        }
      }

      for (const link of record.class_lists) {
        for (const sibling of link.class_list.subject_records) {
          const other = withSchedule(sibling.subject_record);
          if (other.srecord_id === srecordId || !other.time_start || other.days.length === 0) continue;
          if (schedulesOverlap(schedule, other)) {
            throw httpError(
              409,
              `This schedule overlaps with ${other.subject_name} (${other.time_start}-${other.time_end} ${other.days.join("")})`,
            );
          }
        }
      }

      await tx.subjectDay.deleteMany({ where: { srecord_id: srecordId } });
      await tx.subjectDay.createMany({
        data: schedule.days.map((days_of_week) => ({ srecord_id: srecordId, days_of_week })),
      });
      return tx.subjectRecord.update({
        where: { srecord_id: srecordId },
        data: { time_start: toDbTime(schedule.time_start), time_end: toDbTime(schedule.time_end) },
        include: { days: true, teacher: { select: { user_id: true, fname: true, lname: true } } },
      });
    });
    return withSchedule(updated);
  },

  async assignTeacherToSubject(subjectId, teacherId) {
    // Locked with schedule saves so a clash cannot slip in between the check and the update.
    return withNameLock(prisma, SCHEDULE_LOCK, async (tx) => {
      const subject = await findOrThrow(
        () =>
          tx.subjectRecord.findUnique({
            where: { srecord_id: subjectId },
            include: {
              days: true,
              class_lists: {
                include: { class_list: { include: { grade_level: true } } },
              },
            },
          }),
        "Subject record not found",
      );

      await assertActiveUser(tx, teacherId, "Teacher");

      let selfContained = false;
      for (const link of subject.class_lists) {
        const cls = link.class_list;
        if (isSelfContainedGrade(cls.grade_level.grade_level)) {
          selfContained = true;
          if (cls.class_adviser !== teacherId) {
            throw conflict(
              `Subjects of ${cls.grade_level.grade_level} are taught by the class adviser and cannot be assigned to another teacher`,
            );
          }
        }
        await assertNotSelfContainedAdviserElsewhere(tx, teacherId, cls.syear_start, cls.clist_id);
      }

      if (!selfContained) {
        const sched = withSchedule(subject);
        if (!sched.time_start || sched.days.length === 0) throw badRequest(NEEDS_SCHEDULE_MESSAGE);
        const clash = (await loadTeacherConflicts(tx, subjectId))[teacherId];
        if (clash) {
          throw conflict(`This teacher already teaches ${describeTeacherConflict(clash)} at an overlapping time`);
        }
      }

      return tx.subjectRecord.update({
        where: { srecord_id: subjectId },
        data: { subject_teacher: teacherId },
        include: {
          teacher: { select: { user_id: true, fname: true, lname: true } },
          class_lists: {
            include: {
              class_list: {
                include: {
                  grade_level: true,
                  section: true,
                },
              },
            },
          },
        },
      });
    });
  },

  async addStudentToClass(classId, studentData) {
    const classData = await findOrThrow(
      () => prisma.classList.findUnique({ where: { clist_id: classId } }),
      "Class not found",
    );

    const { student_id, fname, lname, sex, lrn_number, syear_start, syear_end } =
      studentData;
    const targetStartYear = parseInt(syear_start) || classData.syear_start;
    const targetEndYear = parseInt(syear_end) || classData.syear_end;

    if (targetEndYear !== targetStartYear + 1) {
      throw badRequest("School Year End must be 1 year after School Year Start");
    }
    if (targetStartYear !== classData.syear_start || targetEndYear !== classData.syear_end) {
      throw badRequest(
        `School year ${targetStartYear}-${targetEndYear} does not match this class list (SY ${classData.syear_start}-${classData.syear_end})`,
      );
    }

    return prisma.$transaction(async (tx) => {
      let student;

      if (student_id) {
        student = await findOrThrow(
          () => tx.student.findUnique({ where: { student_id } }),
          "Student not found",
        );

        ensureStudentMatchesClassGrade(student, classData);

        student = await tx.student.update({
          where: { student_id },
          data: {
            syear_start: targetStartYear,
            syear_end: targetEndYear,
            status: "ENROLLED",
          },
        });
      } else {
        if (!fname || !lname || !lrn_number) {
          throw new Error("First name, last name, and LRN are required");
        }

        const existingStudent = await tx.student.findFirst({
          where: {
            lrn_number: String(lrn_number).trim(),
            syear_start: targetStartYear,
            syear_end: targetEndYear,
          },
        });

        if (existingStudent) {
          ensureStudentMatchesClassGrade(existingStudent, classData);

          student = await tx.student.update({
            where: { student_id: existingStudent.student_id },
            data: {
              fname: toUpperCaseName(String(fname)),
              lname: toUpperCaseName(String(lname)),
              sex: normalizeSex(sex),
              syear_start: targetStartYear,
              syear_end: targetEndYear,
              status: "ENROLLED",
            },
          });
        } else {
          student = await tx.student.create({
            data: {
              fname: toUpperCaseName(String(fname)),
              lname: toUpperCaseName(String(lname)),
              sex: normalizeSex(sex),
              lrn_number: String(lrn_number).trim(),
              gl_id: classData.gl_id,
              syear_start: targetStartYear,
              syear_end: targetEndYear,
              status: "ENROLLED",
            },
          });
        }
      }

      await tx.classListStudent.upsert({
        where: {
          clist_id_student_id: {
            clist_id: classId,
            student_id: student.student_id,
          },
        },
        update: {},
        create: {
          clist_id: classId,
          student_id: student.student_id,
        },
      });

      await syncStudentIntoClassSubjects(tx, classId, student.student_id);

      return student;
    });
  },

  async removeStudentFromClass(classId, studentId) {
    await findOrThrow(
      () => prisma.classList.findUnique({ where: { clist_id: classId } }),
      "Class not found",
    );

    await findOrThrow(
      () => prisma.student.findUnique({ where: { student_id: studentId } }),
      "Student not found",
    );

    const classMembership = await prisma.classListStudent.findUnique({
      where: {
        clist_id_student_id: {
          clist_id: classId,
          student_id: studentId,
        },
      },
    });

    if (!classMembership) {
      throw new Error("Student is not enrolled in this class");
    }

    if (await classHasGrades(prisma, classId, studentId)) {
      throw httpError(400, "Cannot remove a student who already has grades");
    }

    await prisma.$transaction(async (tx) => {
      await removeStudentFromClassSubjects(tx, classId, studentId);
      await tx.classListStudent.delete({
        where: {
          clist_id_student_id: {
            clist_id: classId,
            student_id: studentId,
          },
        },
      });
    });

    return true;
  },

  async addStudentToSubject(subjectId, studentId) {
    const subject = await findOrThrow(
      () =>
        prisma.subjectRecord.findUnique({
          where: { srecord_id: subjectId },
          include: {
            class_lists: true,
          },
        }),
      "Subject record not found",
    );

    const student = await findOrThrow(
      () => prisma.student.findUnique({ where: { student_id: studentId } }),
      "Student not found",
    );

    const classIds = subject.class_lists.map((item) => item.clist_id);
    const classMembership = await prisma.classListStudent.findFirst({
      where: {
        clist_id: { in: classIds },
        student_id: studentId,
      },
    });

    if (!classMembership) {
      throw new Error("Student must belong to the class before joining this subject");
    }

    return prisma.subjectRecordStudent.upsert({
      where: {
        srecord_id_student_id: {
          srecord_id: subjectId,
          student_id: student.student_id,
        },
      },
      update: {},
      create: {
        srecord_id: subjectId,
        student_id: student.student_id,
      },
      include: {
        student: true,
        subject_record: true,
      },
    });
  },

  async removeStudentFromSubject(subjectId, studentId) {
    await findOrThrow(
      () => prisma.subjectRecord.findUnique({ where: { srecord_id: subjectId } }),
      "Subject record not found",
    );

    await findOrThrow(
      () => prisma.student.findUnique({ where: { student_id: studentId } }),
      "Student not found",
    );

    const subjectEnrollment = await prisma.subjectRecordStudent.findFirst({
      where: {
        srecord_id: subjectId,
        student_id: studentId,
      },
    });

    if (!subjectEnrollment) {
      throw new Error("Student is not enrolled in this subject");
    }

    await prisma.subjectRecordStudent.delete({
      where: { srs_id: subjectEnrollment.srs_id },
    });

    return true;
  },

  async getAllSubjects({ page = 1, limit = 10 } = {}) {
    const skip = (parseInt(page) - 1) * clampLimit(limit);
    const take = clampLimit(limit);

    const [subjects, total] = await Promise.all([
      prisma.subjectRecord.findMany({
        skip,
        take,
        include: {
          days: true,
          teacher: { select: { user_id: true, fname: true, lname: true } },
          class_lists: {
            include: {
              class_list: {
                include: {
                  grade_level: true,
                  section: true,
                },
              },
            },
          },
        },
        orderBy: { subject_name: "asc" },
      }),
      prisma.subjectRecord.count(),
    ]);

    return {
      subjects: subjects.map(withSchedule),
      pagination: {
        total,
        page: parseInt(page),
        limit: clampLimit(limit),
        totalPages: Math.ceil(total / clampLimit(limit)),
      },
    };
  },

  async updateStudentGrades({
    subject_id,
    student_id,
    q1_grade,
    q2_grade,
    q3_grade,
    q4_grade,
    reason,
    changed_by,
    user,
  }) {
    await assertCanAccessSubject(subject_id, user);

    const provided = { q1_grade, q2_grade, q3_grade, q4_grade };
    const parsed = {};
    GRADE_QUARTERS.forEach((key, index) => {
      if (provided[key] !== undefined) {
        parsed[key] = parseGradeValue(provided[key], `Q${index + 1}`);
      }
    });

    await findOrThrow(
      () =>
        prisma.subjectRecord.findUnique({ where: { srecord_id: subject_id } }),
      "Subject record not found",
    );

    await findOrThrow(
      () => prisma.student.findUnique({ where: { student_id } }),
      "Student not found",
    );

    const existingRecord = await prisma.subjectRecordStudent.findUnique({
      where: {
        srecord_id_student_id: {
          srecord_id: subject_id,
          student_id,
        },
      },
    });

    if (!existingRecord) {
      const classMembership = await prisma.classListStudent.findFirst({
        where: {
          student_id,
          class_list: {
            subject_records: { some: { srecord_id: subject_id } },
          },
        },
        select: { cls_id: true },
      });

      if (!classMembership) {
        throw new Error("Student is not enrolled in this subject");
      }
    }

    const oldQuarters = pickQuarters(existingRecord);
    // Merge stored quarters with the quarters supplied in this request.
    const newQuarters = { ...oldQuarters, ...parsed };
    const { avg_grade, remarks } = computeAverageAndRemarks(
      GRADE_QUARTERS.map((key) => newQuarters[key]),
    );
    const cleanReason =
      typeof reason === "string" && reason.trim() ? reason.trim() : null;

    return prisma.$transaction(async (tx) => {
      const include = { student: true, subject_record: true };
      const data = { ...newQuarters, avg_grade, remarks };

      const saved = existingRecord
        ? await tx.subjectRecordStudent.update({
            where: { srs_id: existingRecord.srs_id },
            data,
            include,
          })
        : await tx.subjectRecordStudent.create({
            data: { srecord_id: subject_id, student_id, ...data },
            include,
          });

      if (quartersChanged(oldQuarters, newQuarters)) {
        await tx.gradeAuditLog.create({
          data: {
            srecord_id: subject_id,
            student_id,
            changed_by: changed_by ?? null,
            source: "manual",
            old_values: oldQuarters,
            new_values: newQuarters,
            reason: cleanReason,
          },
        });
      }

      return saved;
    });
  },

  async getGradeHistory(subject_id, student_id, user) {
    await assertCanAccessSubject(subject_id, user);
    return prisma.gradeAuditLog.findMany({
      where: { srecord_id: subject_id, student_id },
      include: { user: { select: { fname: true, lname: true } } },
      orderBy: [{ created_at: "desc" }, { audit_id: "desc" }],
    });
  },

  async updateAttendance(attendanceData, user) {
    const { student_id, school_days, days_present, days_absent, month } =
      attendanceData;

    // ✅ FIX: was incorrectly using prisma.user.findUnique with user_id.
    //    Students are a separate model with their own student_id PK.
    await findOrThrow(
      () => prisma.student.findUnique({ where: { student_id } }),
      "Student not found",
    );

    if (user && !isPrivilegedImporter(user)) {
      const advised = await prisma.classListStudent.findFirst({
        where: { student_id, class_list: { class_adviser: user.user_id } },
        select: { cls_id: true },
      });
      if (!advised) throw forbidden();
    }

    if (days_present + days_absent > school_days) {
      throw new Error(
        "Days present and days absent cannot exceed total school days",
      );
    }

    const existingRecord = await prisma.attendanceRecord.findFirst({
      where: { student_id, month },
    });

    if (existingRecord) {
      return prisma.attendanceRecord.update({
        where: { attendance_id: existingRecord.attendance_id },
        data: { school_days, days_present, days_absent },
      });
    }

    return prisma.attendanceRecord.create({
      data: { student_id, school_days, days_present, days_absent, month },
    });
  },

  // Class roster, schedule and report-card export: Teachers only for classes they advise.
  async authorizeClassAdviser(classId, user) {
    if (isPrivilegedImporter(user)) return;
    const classData = await prisma.classList.findUnique({
      where: { clist_id: classId },
      select: { class_adviser: true },
    });
    if (!classData) throw httpError(404, "Class not found");
    if (classData.class_adviser !== user.user_id) throw forbidden();
  },

  // Adviser's consolidated view: one general average per quarter for every student.
  async getQuarterlyAverages(classId) {
    const entries = await prisma.classListStudent.findMany({
      where: { clist_id: classId },
      select: {
        student: {
          select: {
            student_id: true,
            lrn_number: true,
            fname: true,
            lname: true,
            subject_records: {
              select: { q1_grade: true, q2_grade: true, q3_grade: true, q4_grade: true },
            },
          },
        },
      },
      orderBy: [{ student: { lname: "asc" } }, { student: { fname: "asc" } }],
    });
    return entries.map(({ student: { subject_records, ...student } }) => ({
      ...student,
      ...quarterGeneralAverages(subject_records),
    }));
  },

  // Subject roster: the subject teacher, or the adviser of a class that has the subject.
  async authorizeSubjectRoster(srecord_id, user) {
    if (isPrivilegedImporter(user)) return;
    const subject = await prisma.subjectRecord.findUnique({
      where: { srecord_id },
      select: {
        subject_teacher: true,
        class_lists: { select: { class_list: { select: { class_adviser: true } } } },
      },
    });
    if (!subject) throw httpError(404, "Subject record not found");
    const allowed =
      subject.subject_teacher === user.user_id ||
      subject.class_lists.some((item) => item.class_list.class_adviser === user.user_id);
    if (!allowed) throw forbidden();
  },

  async authorizeClassImport(classId, user) {
    return loadClassForImport(classId, user);
  },

  // Grade 3-6 advisers view grades only; Admin/Principal may still import.
  async authorizeClassGradeImport(classId, user) {
    const classData = await loadClassForImport(classId, user);
    if (
      user &&
      !isPrivilegedImporter(user) &&
      isViewOnlyAdviserGrade(classData.grade_level?.grade_level)
    ) {
      throw new ImportError(
        "Class advisers of Grades 3-6 can only view grades. Ask the subject teacher, an Admin or the Principal to upload this file.",
        403,
      );
    }
    return classData;
  },

  // Data that pre-fills the downloadable grade templates (same access rules as importing).
  async getClassTemplateData(classId, user, { attendanceOnly = false } = {}) {
    // Grade 3-6 advisers cannot import grades but own the attendance sheet.
    if (attendanceOnly) await this.authorizeClassImport(classId, user);
    else await this.authorizeClassGradeImport(classId, user);
    const [classStudents, classSubjects, classList] = await Promise.all([
      loadClassStudentsForImport(classId),
      prisma.classListSubjectRecord.findMany({
        where: { clist_id: classId },
        select: { subject_record: { select: { subject_name: true } } },
      }),
      prisma.classList.findUnique({
        where: { clist_id: classId },
        select: { grade_level: { select: { grade_level: true } }, section: { select: { section_name: true } } },
      }),
    ]);
    // Recorded absences pre-fill the attendance sheet.
    const records = classStudents.length
      ? await prisma.attendanceRecord.findMany({
          where: { student_id: { in: classStudents.map((s) => s.student_id) }, month: { in: ATTENDANCE_MONTHS } },
          select: { student_id: true, month: true, days_absent: true },
        })
      : [];
    const absencesById = new Map();
    records.forEach((r) => {
      if (!absencesById.has(r.student_id)) absencesById.set(r.student_id, {});
      absencesById.get(r.student_id)[r.month] = r.days_absent;
    });
    const students = classStudents.map((s) => ({ ...s, absences: absencesById.get(s.student_id) }));
    return {
      gradeLevel: classList?.grade_level?.grade_level,
      section: classList?.section?.section_name,
      students,
      subjects: classSubjects.map((item) => item.subject_record.subject_name).sort((x, y) => x.localeCompare(y)),
    };
  },

  async getSubjectTemplateData(srecord_id, user) {
    const subjectRecord = await this.authorizeSubjectImport(srecord_id, user);
    const students = await prisma.student.findMany({
      where: { subject_records: { some: { srecord_id } } },
      select: { student_id: true, fname: true, lname: true, lrn_number: true, sex: true },
    });
    const link = await prisma.classListSubjectRecord.findFirst({
      where: { srecord_id },
      select: {
        class_list: {
          select: { grade_level: { select: { grade_level: true } }, section: { select: { section_name: true } } },
        },
      },
    });
    return {
      students,
      subjectName: subjectRecord.subject_name,
      gradeLevel: link?.class_list.grade_level.grade_level,
      section: link?.class_list.section.section_name,
    };
  },

  async authorizeSubjectImport(srecord_id, user) {
    const subjectRecord = await prisma.subjectRecord.findUnique({
      where: { srecord_id },
      select: { srecord_id: true, subject_name: true, subject_teacher: true },
    });
    if (!subjectRecord) throw importNotFound("Subject");

    if (user && !isPrivilegedImporter(user) && subjectRecord.subject_teacher !== user.user_id) {
      throw new ImportError(
        "You can only import grades for subjects you teach. Ask the subject teacher, an Admin or the Principal to upload this file.",
        403,
      );
    }
    return subjectRecord;
  },

  async importGrades(srecord_id, rows, changedBy = null) {
    const subjectRecord = await prisma.subjectRecord.findUnique({
      where: { srecord_id },
      select: { srecord_id: true, subject_name: true },
    });
    if (!subjectRecord) throw importNotFound("Subject");

    const subjectStudents = await prisma.subjectRecordStudent.findMany({
      where: { srecord_id },
      select: { student_id: true },
    });

    if (subjectStudents.length === 0) {
      throw new ImportError(
        "No students are enrolled in this subject. Enroll students in the subject first, then import the grades.",
        400,
      );
    }

    const expectedTitle = normalizeSubjectTitle(subjectRecord.subject_name);
    const titleFailures = [];
    const rowsToPrepare = [];
    rows.forEach((row) => {
      const providedTitle = normalizeSubjectTitle(row?.subject_title);
      if (providedTitle && providedTitle !== expectedTitle) {
        titleFailures.push(
          createFailure({
            row: row.rowNumber,
            sheet: row.sheet,
            identifier: buildGradeFailureLabel(row),
            field: "Subject",
            reason: `Subject title "${String(row.subject_title).trim()}" does not match the selected subject "${subjectRecord.subject_name}".`,
          }),
        );
        return;
      }
      rowsToPrepare.push(row);
    });

    const prepared = await prepareSubjectGradeImport(srecord_id, rowsToPrepare, {
      allowedStudentIds: subjectStudents.map((student) => student.student_id),
      changedBy,
      scopeLabel: "this subject",
    });
    const failures = [...titleFailures, ...prepared.failures];

    assertSomethingImportable(prepared.counts, failures);

    await prisma.$transaction(
      (tx) => applySubjectGradeImport(tx, prepared),
      GRADE_IMPORT_TX_OPTIONS,
    );

    return {
      records: await fetchImportedGradeRecords([prepared]),
      counts: prepared.counts,
      failures,
      warnings: [],
    };
  },

  async importClassGrades(classId, rows, changedBy = null) {
    await loadClassForImport(classId);

    const { preparedList, counts, failures } = await prepareClassGradeImport(
      classId,
      rows,
      changedBy,
    );
    assertSomethingImportable(counts, failures);

    await prisma.$transaction(async (tx) => {
      for (const prepared of preparedList) {
        await applySubjectGradeImport(tx, prepared);
      }
    }, GRADE_IMPORT_TX_OPTIONS);

    return {
      records: await fetchImportedGradeRecords(preparedList),
      counts,
      failures,
      warnings: [],
    };
  },

  async importAttendance(rows, classId) {
    if (classId) await loadClassForImport(classId);

    const prepared = await prepareAttendanceImport(rows, classId);
    assertSomethingImportable(prepared.counts, prepared.failures, prepared.warnings);

    await prisma.$transaction(
      (tx) => applyAttendanceImport(tx, prepared),
      GRADE_IMPORT_TX_OPTIONS,
    );

    return {
      records: await fetchImportedAttendanceRecords(prepared.touchedStudentIds),
      counts: prepared.counts,
      failures: prepared.failures,
      warnings: prepared.warnings,
    };
  },

  async importClassWorkbook(classId, gradeRows, attendanceRows, changedBy = null) {
    await loadClassForImport(classId);

    const grades = await prepareClassGradeImport(classId, gradeRows, changedBy);
    const attendance = await prepareAttendanceImport(attendanceRows, classId);

    const counts = sumCounts([grades.counts, attendance.counts]);
    const failures = [...grades.failures, ...attendance.failures];
    assertSomethingImportable(counts, failures, attendance.warnings);

    // Grades and attendance are written together so a failure leaves nothing half-imported.
    await prisma.$transaction(async (tx) => {
      for (const prepared of grades.preparedList) {
        await applySubjectGradeImport(tx, prepared);
      }
      await applyAttendanceImport(tx, attendance);
    }, GRADE_IMPORT_TX_OPTIONS);

    return {
      gradeRecords: await fetchImportedGradeRecords(grades.preparedList),
      attendanceRecords: await fetchImportedAttendanceRecords(attendance.touchedStudentIds),
      counts,
      failures,
      warnings: attendance.warnings,
    };
  },

  async importStudents(classId, rows) {
    const classData = await loadClassForImport(classId);

    const failures = [];
    const normalizedRows = [];
    const firstRowByLrn = new Map();

    for (const row of rows) {
      const rowNumber = row?.rowNumber ?? 0;
      const fname = row?.fname ? String(row.fname).trim() : "";
      const lname = row?.lname ? String(row.lname).trim() : "";
      const lrn = row?.lrn ? String(row.lrn).trim() : "";
      const identifier = lrn || `${fname} ${lname}`.trim();
      const fail = (field, reason) =>
        failures.push(createFailure({ row: rowNumber, identifier, field, reason }));

      if (!lrn) {
        fail("LRN Number", "LRN Number is required.");
        continue;
      }
      if (!LRN_PATTERN.test(lrn)) {
        fail("LRN Number", describeLrnProblem(lrn) ?? `LRN must be exactly 12 digits (got "${lrn}").`);
        continue;
      }
      if (!fname) {
        fail("First Name", 'First Name is required. In a "Student Name" column, write the name as "Last, First".');
        continue;
      }
      if (!lname) {
        fail("Last Name", "Last Name is required.");
        continue;
      }

      const checked = validateStudentFields(
        {
          fname,
          lname,
          sex: row?.sex,
          syear_start: row?.syear_start,
          syear_end: row?.syear_end,
        },
        { syear_start: classData.syear_start, syear_end: classData.syear_end },
      );
      if (checked.error) {
        fail(checked.error.field, checked.error.reason);
        continue;
      }
      const { sex, syear_start, syear_end } = checked;

      if (syear_start !== classData.syear_start || syear_end !== classData.syear_end) {
        fail(
          "School Year Start",
          `School year ${syear_start}-${syear_end} does not match this class list (SY ${classData.syear_start}-${classData.syear_end}).`,
        );
        continue;
      }

      if (firstRowByLrn.has(lrn)) {
        fail("LRN Number", `Duplicate LRN in this file (first used on row ${firstRowByLrn.get(lrn)}).`);
        continue;
      }
      firstRowByLrn.set(lrn, rowNumber);

      normalizedRows.push({
        rowNumber,
        fname: toUpperCaseName(fname),
        lname: toUpperCaseName(lname),
        sex,
        lrn_number: lrn,
        syear_start,
        syear_end,
      });
    }

    if (normalizedRows.length === 0) {
      assertSomethingImportable({ added: 0, replaced: 0, unchanged: 0 }, failures);
    }

    const existingStudents = await prisma.student.findMany({
      where: {
        lrn_number: {
          in: normalizedRows.map((row) => row.lrn_number),
        },
      },
      select: {
        student_id: true,
        fname: true,
        lname: true,
        sex: true,
        lrn_number: true,
        gl_id: true,
        syear_start: true,
        syear_end: true,
        status: true,
      },
    });

    const existingStudentByKey = new Map(
      existingStudents.map((student) => [
        studentYearKey(student.lrn_number, student.syear_start, student.syear_end),
        student,
      ]),
    );

    const classSubjects = await prisma.classListSubjectRecord.findMany({
      where: { clist_id: classId },
      select: { srecord_id: true },
    });

    const existingEnrollments = await prisma.classListStudent.findMany({
      where: {
        clist_id: classId,
        student_id: { in: existingStudents.map((student) => student.student_id) },
      },
      select: { student_id: true },
    });
    const alreadyEnrolledIds = new Set(
      existingEnrollments.map((enrollment) => enrollment.student_id),
    );

    const gradeLevelName = classData.grade_level?.grade_level ?? "this class's grade level";

    return prisma.$transaction(async (tx) => {
      const enrolledStudents = [];
      let added = 0;
      let replaced = 0;
      let unchanged = 0;

      for (const row of normalizedRows) {
        const rowKey = studentYearKey(row.lrn_number, row.syear_start, row.syear_end);
        const existingStudent = existingStudentByKey.get(rowKey);
        const payload = {
          fname: row.fname,
          lname: row.lname,
          sex: row.sex,
          lrn_number: row.lrn_number,
          gl_id: classData.gl_id,
          syear_start: row.syear_start,
          syear_end: row.syear_end,
          status: "ENROLLED",
        };

        if (existingStudent) {
          const mismatch = describeIdentityMismatch(existingStudent, row);
          if (mismatch) {
            failures.push(
              createFailure({ row: row.rowNumber, identifier: row.lrn_number, ...mismatch }),
            );
            continue;
          }
          // Identity matches apart from case or spacing: keep the stored spelling.
          const { fname, lname, sex } = existingStudent;
          Object.assign(payload, { fname, lname, sex });

          if (existingStudent.gl_id !== classData.gl_id) {
            failures.push(
              createFailure({
                row: row.rowNumber,
                identifier: row.lrn_number,
                field: "LRN Number",
                reason: `This student is already registered under a different grade level than ${gradeLevelName}. Change the student's grade level first or import them into the matching class.`,
              }),
            );
            continue;
          }

          const alreadyEnrolled = alreadyEnrolledIds.has(existingStudent.student_id);
          const unchangedRecord = isClassImportStudentUnchanged(existingStudent, payload);

          if (alreadyEnrolled && unchangedRecord) {
            enrolledStudents.push(existingStudent);
            unchanged += 1;
            continue;
          }

          const updatedStudent = unchangedRecord
            ? existingStudent
            : await tx.student.update({
                where: { student_id: existingStudent.student_id },
                data: {
                  syear_start: payload.syear_start,
                  syear_end: payload.syear_end,
                  status: payload.status,
                },
              });

          enrolledStudents.push(updatedStudent);
          existingStudentByKey.set(rowKey, updatedStudent);

          if (alreadyEnrolled) {
            replaced += 1;
          } else {
            added += 1;
          }
          continue;
        }

        // Class list imports only enroll students already in the students table.
        failures.push(
          createFailure({
            row: row.rowNumber,
            identifier: row.lrn_number,
            field: "LRN Number",
            reason: `No student with this LRN exists for SY ${row.syear_start}-${row.syear_end}. Add the student under Manage Students first.`,
          }),
        );
      }

      assertSomethingImportable({ added, replaced, unchanged }, failures);

      const studentIds = enrolledStudents.map((student) => student.student_id);

      await tx.classListStudent.createMany({
        data: studentIds.map((student_id) => ({ clist_id: classId, student_id })),
        skipDuplicates: true,
      });

      if (classSubjects.length > 0) {
        await tx.subjectRecordStudent.createMany({
          data: studentIds.flatMap((student_id) =>
            classSubjects.map((subject) => ({
              srecord_id: subject.srecord_id,
              student_id,
            })),
          ),
          skipDuplicates: true,
        });
      }

      return {
        students: enrolledStudents,
        counts: { added, replaced, unchanged },
        failures,
        warnings: [],
      };
    }, GRADE_IMPORT_TX_OPTIONS);
  },

  async exportAllQuartersGrades(classId) {
    // Fetch class data including the adviser user for their name
    const [classData, principalRecord] = await Promise.all([
      prisma.classList.findUnique({
        where: { clist_id: classId },
        include: {
          grade_level: true,
          section: true,
          adviser: { select: { fname: true, lname: true } },
          students: {
            include: {
              student: {
                include: {
                  grade_level: true,
                  subject_records: {
                    include: {
                      subject_record: true,
                    },
                  },
                  attendance_records: true,
                },
              },
            },
          },
        },
      }),
      // Fetch first Principal user for the report card signature field
      prisma.userRole_Model.findFirst({
        where: { role: "Principal" },
        include: { user: { select: { fname: true, lname: true } } },
      }),
    ]);

    if (!classData) {
      throw new Error("Class not found");
    }

    const adviserName = classData.adviser
      ? `${classData.adviser.fname} ${classData.adviser.lname}`
      : "";
    const principalName = principalRecord?.user
      ? `${principalRecord.user.fname} ${principalRecord.user.lname}`
      : "";

    const classInfo = {
      grade_level:    classData.grade_level?.grade_level ?? "",
      section_name:   classData.section?.section_name ?? "",
      syear_start:    classData.syear_start,
      syear_end:      classData.syear_end,
      adviser_name:   adviserName,
      principal_name: principalName,
    };

    const students = classData.students
      .map((entry) => entry.student)
      .sort((left, right) =>
        `${left.lname} ${left.fname}`.localeCompare(`${right.lname} ${right.fname}`),
      );

    // generateReportCard returns the appropriate async generator function,
    // or null when there is no template for that grade level.
    const gradeLevel = classInfo.grade_level;
    const generator = generateReportCard(gradeLevel);

    if (!generator) {
      throw new Error(`No report card template available for grade level: "${gradeLevel}"`);
    }

    // Generate all PDFs concurrently — generators are async (pdf-lib).
    const zipEntries = await Promise.all(
      students.map(async (student) => {
        const pdfBytes = await generator({ student, classInfo });
        return {
          name: `${sanitizeFileName(student.lname)}_${sanitizeFileName(student.fname)}_${sanitizeFileName(student.lrn_number)}_ReportCard.pdf`,
          content: Buffer.from(pdfBytes),
        };
      }),
    );

    const zipFileName = `${sanitizeFileName(classInfo.grade_level)}-${sanitizeFileName(classInfo.section_name)}_Quarterly_Grades.zip`;

    return {
      fileName: zipFileName,
      contentType: "application/zip",
      buffer: createZipBuffer(zipEntries),
    };
  },
};

const { wrapService } = require("../utils/cache");

// Reads are cached (args incl. user/roles are in the key); every other method clears the cache.
module.exports = wrapService(classesService, {
  ns: "classes",
  reads: {"getAllClasses":30000,"getTeacherClasses":30000,"getTeacherSubjects":30000,"getAllSections":300000,"getAllGradeLevels":600000,"getClassById":30000,"getAvailableSubjectsForClass":30000,"getClassSubjects":30000,"getClassSchedule":30000,"getTeacherConflicts":30000,"getAllSubjects":30000,"getGradeHistory":30000,"getQuarterlyAverages":30000},
  pure: ["authorizeClassAdviser","authorizeSubjectRoster","authorizeClassImport","authorizeClassGradeImport","authorizeSubjectImport","getClassTemplateData","getSubjectTemplateData","exportAllQuartersGrades"],
});
