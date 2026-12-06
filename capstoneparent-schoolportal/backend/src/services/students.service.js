const { generateReportCard } = require("../utils/gradeConfig");
const { clampLimit } = require("../utils/pagination");

const { toUpperCaseName } = require("../utils/titleCase");
const prisma = require("../config/database");
const {
  createFailure,
  assertSomethingImportable,
  validateStudentFields,
  LRN_PATTERN,
} = require("../utils/importResult");
const { describeIdentityMismatch, describeLrnProblem } = require("../utils/importValidation");
const {
  buildStudentGradePdf,
  sanitizeFileName,
} = require("../utils/gradeExport");

const normalizeSex = (sex) => {
  if (sex === "Male") return "M";
  if (sex === "Female") return "F";
  return sex;
};

const SCHOOL_YEAR_PAST_MESSAGE = "School year start cannot be earlier than the current year";

// A student record is unique per LRN and school year.
const studentYearKey = (lrn, syearStart, syearEnd) => `${lrn}|${syearStart}|${syearEnd}`;

const STUDENT_STATUSES = ["ENROLLED", "GRADUATED", "TRANSFERRED", "DROPPED", "SUSPENDED"];

const normalizeGradeLevelName = (gradeLevel) => {
  const normalized = String(gradeLevel || "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");

  const gradeAliases = {
    kinder: "Kindergarten",
    kindergarten: "Kindergarten",
    "grade 1": "Grade 1",
    "grade 2": "Grade 2",
    "grade 3": "Grade 3",
    "grade 4": "Grade 4",
    "grade 5": "Grade 5",
    "grade 6": "Grade 6",
  };

  return gradeAliases[normalized] ?? null;
};

const isImportedStudentUnchanged = (existingStudent, payload) =>
  existingStudent &&
  existingStudent.fname === payload.fname &&
  existingStudent.lname === payload.lname &&
  existingStudent.sex === payload.sex &&
  existingStudent.lrn_number === payload.lrn_number &&
  existingStudent.gl_id === payload.gl_id &&
  existingStudent.syear_start === payload.syear_start &&
  existingStudent.syear_end === payload.syear_end &&
  existingStudent.status === payload.status;

const studentsService = {
  /**
   * Public exact-LRN lookup used during parent registration.
   * Returns at most one ENROLLED student matching the full 12-digit LRN.
   * Only exposes the fields the registration UI displays.
   */
  async searchByLRN(lrn) {
    const students = await prisma.student.findMany({
      where: {
        lrn_number: String(lrn),
        status: "ENROLLED",
      },
      select: {
        student_id: true,
        lrn_number: true,
        fname: true,
        lname: true,
        parent_registrations: {
          where: {
            registration: {
              status: "VERIFIED",
            },
          },
          select: { prs_id: true },
          take: 1,
        },
        grade_level: {
          select: { grade_level: true },
        },
      },
      take: 1,
    });

    return students.map(({ parent_registrations, ...s }) => ({
      ...s,
      is_verified: parent_registrations.length > 0,
    }));
  },

  /**
   * Admin, Principal and Teacher can see every student (Manage Students is
   * shared by all three). Returns true when access is allowed.
   */
  async canAccessStudent(user, _studentId) {
    const roles = (user?.roles || []).map((r) => r.role);
    return ["Admin", "Principal", "Teacher"].some((role) => roles.includes(role));
  },

  /**
   * Report cards: Admin/Principal export any student; a Teacher only students in a
   * class they advise or a subject they teach.
   */
  async canExportStudent(user, studentId) {
    const roles = (user?.roles || []).map((r) => r.role);
    if (roles.includes("Admin") || roles.includes("Principal")) return true;
    if (!roles.includes("Teacher")) return false;
    const match = await prisma.student.findFirst({
      where: {
        student_id: studentId,
        OR: [
          { class_lists: { some: { class_list: { class_adviser: user.user_id } } } },
          { subject_records: { some: { subject_record: { subject_teacher: user.user_id } } } },
        ],
      },
      select: { student_id: true },
    });
    return Boolean(match);
  },

  /**
   * Prisma where-fragment restricting student visibility. Returns null for
   * Admin/Principal/Teacher (unrestricted); other users match nothing.
   */
  studentAccessFilter(user) {
    const roles = (user?.roles || []).map((r) => r.role);
    if (["Admin", "Principal", "Teacher"].some((role) => roles.includes(role))) return null;
    return { student_id: -1 };
  },

  async lookupStudents(queryText, user, clistId) {
    const normalizedQuery = String(queryText || "").trim();
    if (!normalizedQuery) {
      return [];
    }

    const isNumericLookup = /^\d+$/.test(normalizedQuery);
    const nameTokens = normalizedQuery
      .toLowerCase()
      .split(/\s+/)
      .filter(Boolean);

    const accessFilter = this.studentAccessFilter(user);
    const searchWhere = isNumericLookup
      ? {
          lrn_number: {
            startsWith: normalizedQuery,
          },
        }
      : {
          AND: nameTokens.map((token) => ({
            OR: [
              { fname: { contains: token, mode: "insensitive" } },
              { lname: { contains: token, mode: "insensitive" } },
            ],
          })),
        };

    // When adding to a class, only offer students matching its grade level and school year.
    let classWhere = null;
    if (clistId) {
      const classList = await prisma.classList.findUnique({
        where: { clist_id: parseInt(clistId) },
        select: { gl_id: true, syear_start: true, syear_end: true },
      });
      if (!classList) return [];
      classWhere = {
        gl_id: classList.gl_id,
        syear_start: classList.syear_start,
        syear_end: classList.syear_end,
      };
    }

    const filters = [searchWhere, accessFilter, classWhere].filter(Boolean);
    const students = await prisma.student.findMany({
      where: filters.length > 1 ? { AND: filters } : searchWhere,
      select: {
        student_id: true,
        lrn_number: true,
        fname: true,
        lname: true,
        status: true,
        grade_level: {
          select: { grade_level: true },
        },
        parent_registrations: {
          where: {
            registration: {
              status: "VERIFIED",
            },
          },
          select: { prs_id: true },
          take: 1,
        },
      },
      orderBy: [{ fname: "asc" }, { lname: "asc" }, { lrn_number: "asc" }],
      take: 20,
    });

    return students;
  },

  async getSchoolYears(user) {
    const accessFilter = this.studentAccessFilter(user);
    const rows = await prisma.student.findMany({
      where: accessFilter ? { AND: [accessFilter] } : {},
      distinct: ["syear_start"],
      select: { syear_start: true },
      orderBy: { syear_start: "desc" },
    });
    return rows.map((r) => r.syear_start);
  },

  async getAllStudents({
    page = 1,
    limit = 10,
    status,
    grade_level,
    syear_start,
    clist_id,
    search,
    group_by_lrn,
    user,
  } = {}) {
    const skip = (parseInt(page) - 1) * clampLimit(limit, 100000);
    const take = clampLimit(limit, 100000);

    const where = {};
    const accessFilter = this.studentAccessFilter(user);
    if (accessFilter) where.AND = [accessFilter];
    if (status) where.status = status;
    if (grade_level) where.gl_id = parseInt(grade_level);
    if (syear_start) where.syear_start = parseInt(syear_start);
    
    if (clist_id) {
      where.class_lists = {
        some: {
          clist_id: parseInt(clist_id),
        },
      };
    }

    if (search) {
      const normalizedQuery = String(search).trim();
      const isNumericLookup = /^\d+$/.test(normalizedQuery);
      
      if (isNumericLookup) {
        where.lrn_number = {
          startsWith: normalizedQuery,
        };
      } else {
        const nameTokens = normalizedQuery
          .toLowerCase()
          .split(/\s+/)
          .filter(Boolean);
          
        if (nameTokens.length > 0) {
          where.AND = [
            ...(where.AND || []),
            ...nameTokens.map((token) => ({
              OR: [
                { fname: { contains: token, mode: "insensitive" } },
                { lname: { contains: token, mode: "insensitive" } },
              ],
            })),
          ];
        }
      }
    }

    const studentSelect = {
      student_id: true,
      fname: true,
      lname: true,
      sex: true,
      lrn_number: true,
      gl_id: true,
      syear_start: true,
      syear_end: true,
      status: true,
      created_at: true,
      updated_at: true,
      grade_level: true,
      class_lists: {
        select: {
          clist_id: true,
          class_list: {
            select: {
              section: {
                select: {
                  section_name: true,
                },
              },
            },
          },
        },
      },
      subject_records: {
        select: {
          srs_id: true,
          srecord_id: true,
          student_id: true,
          q1_grade: true,
          q2_grade: true,
          q3_grade: true,
          q4_grade: true,
          avg_grade: true,
          remarks: true,
          subject_record: {
            select: {
              subject_name: true,
              class_lists: {
                select: { clist_id: true }
              },
            },
          },
        }
      },
    };

    if (group_by_lrn === true || group_by_lrn === "true") {
      return this.getGroupedStudents({
        where,
        accessFilter,
        filters: { status, grade_level, syear_start },
        page: parseInt(page),
        limit: take,
        skip,
        studentSelect,
      });
    }

    const [students, total] = await Promise.all([
      prisma.student.findMany({
        where,
        skip,
        take,
        select: studentSelect,
        orderBy: [{ fname: "asc" }, { lname: "asc" }],
      }),
      prisma.student.count({ where }),
    ]);

    const studentsWithClass = students.map((student) => {
      // If clist_id was provided in query, prioritize that specific membership
      // otherwise fallback to the first one found.
      const targetClistId = clist_id ? parseInt(clist_id) : null;
      const matchedClassList = targetClistId
        ? student.class_lists.find(cl => cl.clist_id === targetClistId)
        : student.class_lists?.[0];

      const effective_clist_id = matchedClassList?.clist_id ?? null;
      const section_name =
        matchedClassList?.class_list?.section?.section_name ?? null;

      return {
        ...student,
        clist_id: effective_clist_id,
        section_name,
      };
    });

    return {
      students: studentsWithClass,
      pagination: {
        total,
        page: parseInt(page),
        limit: clampLimit(limit, 100000),
        totalPages: Math.ceil(total / clampLimit(limit, 100000)),
      },
    };
  },

  // One row per LRN: every school-year record is collated into `school_years`, and the row's
  // own fields come from the latest record that matches the active filters (or the latest overall).
  async getGroupedStudents({ where, accessFilter, filters, page, limit, skip, studentSelect }) {
    const groups = await prisma.student.groupBy({
      by: ["lrn_number"],
      where,
      _min: { fname: true, lname: true },
      orderBy: [{ _min: { fname: "asc" } }, { _min: { lname: "asc" } }, { lrn_number: "asc" }],
    });
    const total = groups.length;
    const lrns = groups.slice(skip, skip + limit).map((g) => g.lrn_number);

    const records = await prisma.student.findMany({
      where: {
        lrn_number: { in: lrns },
        ...(accessFilter ? { AND: [accessFilter] } : {}),
      },
      select: studentSelect,
      orderBy: [{ syear_start: "asc" }, { student_id: "asc" }],
    });

    const matchesFilters = (r) =>
      (!filters.status || r.status === filters.status) &&
      (!filters.grade_level || r.gl_id === parseInt(filters.grade_level)) &&
      (!filters.syear_start || r.syear_start === parseInt(filters.syear_start));

    const byLrn = new Map();
    for (const record of records) {
      if (!byLrn.has(record.lrn_number)) byLrn.set(record.lrn_number, []);
      byLrn.get(record.lrn_number).push(record);
    }

    const students = lrns.map((lrn) => {
      const history = byLrn.get(lrn) ?? [];
      const matching = history.filter(matchesFilters);
      const display = (matching.length ? matching : history).at(-1);
      const section_name = display.class_lists?.[0]?.class_list?.section?.section_name ?? null;
      return {
        ...display,
        clist_id: display.class_lists?.[0]?.clist_id ?? null,
        section_name,
        school_years: history.map((r) => ({
          student_id: r.student_id,
          syear_start: r.syear_start,
          syear_end: r.syear_end,
        })),
      };
    });

    return {
      students,
      pagination: { total, page, limit, totalPages: Math.ceil(total / limit) },
    };
  },

  async getStudentById(studentId) {
    const student = await prisma.student.findUnique({
      where: { student_id: studentId },
      include: {
        grade_level: true,
        class_lists: true,
        subject_records: {
          include: {
            subject_record: {
              include: {
                teacher: {
                  select: {
                    user_id: true,
                    fname: true,
                    lname: true,
                  },
                },
              },
            },
          },
        },
        attendance_records: true,
      },
    });

    if (!student) {
      throw new Error("Student not found");
    }

    return student;
  },

  async createStudent(studentData) {
    const {
      fname,
      lname,
      sex,
      lrn_number,
      gl_id,
      syear_start,
      syear_end,
      status,
    } =
      studentData;

    // Check if grade level exists
    const gradeLevel = await prisma.gradeLevel.findUnique({
      where: { gl_id },
    });
    if (!gradeLevel) {
      throw new Error("Grade level not found");
    }

    // Check if LRN is already in use
    const existingStudent = await prisma.student.findFirst({
      where: { lrn_number, syear_start, syear_end },
    });
    if (existingStudent) {
      throw new Error("A student with this LRN already exists for this school year");
    }

    const student = await prisma.student.create({
      data: {
        fname: toUpperCaseName(fname),
        lname: toUpperCaseName(lname),
        sex: normalizeSex(sex),
        lrn_number,
        gl_id,
        syear_start,
        syear_end,
        ...(status ? { status } : {}),
      },
      include: {
        grade_level: true,
      },
    });

    return student;
  },

  async importStudents(rows) {
    const gradeLevels = await prisma.gradeLevel.findMany({
      select: { gl_id: true, grade_level: true },
    });

    const gradeLevelMap = new Map(
      gradeLevels.map((gradeLevel) => [
        gradeLevel.grade_level.trim().toLowerCase(),
        gradeLevel.gl_id,
      ]),
    );
    const validGradeLevelNames = gradeLevels.map((gradeLevel) => gradeLevel.grade_level);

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

      const checked = validateStudentFields({
        fname,
        lname,
        sex: row?.sex,
        syear_start: row?.syear_start,
        syear_end: row?.syear_end,
      });
      if (checked.error) {
        fail(checked.error.field, checked.error.reason);
        continue;
      }
      const { sex, syear_start, syear_end } = checked;

      const rawGradeLevel = String(row?.grade_level ?? "").trim();
      if (!rawGradeLevel) {
        fail("Grade Level", "Grade Level is required.");
        continue;
      }
      const normalizedGradeLevel = normalizeGradeLevelName(rawGradeLevel);
      const gl_id = normalizedGradeLevel
        ? gradeLevelMap.get(normalizedGradeLevel.toLowerCase())
        : undefined;
      if (!gl_id) {
        fail(
          "Grade Level",
          `Unknown grade level "${rawGradeLevel}". Use one of: ${validGradeLevelNames.join(", ")}.`,
        );
        continue;
      }

      const status = String(row?.status ?? "").trim().toUpperCase() || "ENROLLED";
      if (!STUDENT_STATUSES.includes(status)) {
        fail("Status", `Unknown status "${row.status}". Use one of: ${STUDENT_STATUSES.join(", ")}.`);
        continue;
      }

      const fileKey = studentYearKey(lrn, syear_start, syear_end);
      if (firstRowByLrn.has(fileKey)) {
        fail("LRN Number", `Duplicate LRN for the same school year in this file (first used on row ${firstRowByLrn.get(fileKey)}).`);
        continue;
      }
      firstRowByLrn.set(fileKey, rowNumber);

      normalizedRows.push({
        rowNumber,
        status,
        fname: toUpperCaseName(fname),
        lname: toUpperCaseName(lname),
        sex,
        lrn_number: lrn,
        gl_id,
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
          in: [...new Set(normalizedRows.map((row) => row.lrn_number))],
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

    // Latest record per LRN, used when the row's school year has no record yet.
    const latestByLrn = new Map(
      [...existingStudents]
        .sort((a, b) => a.syear_start - b.syear_start)
        .map((student) => [student.lrn_number, student]),
    );

    const importSummary = await prisma.$transaction(async (tx) => {
      const ids = [];
      let added = 0;
      let replaced = 0;
      let unchanged = 0;

      for (const row of normalizedRows) {
        const payload = {
          fname: row.fname,
          lname: row.lname,
          sex: row.sex,
          lrn_number: row.lrn_number,
          gl_id: row.gl_id,
          syear_start: row.syear_start,
          syear_end: row.syear_end,
          status: row.status,
        };

        const rowKey = studentYearKey(row.lrn_number, row.syear_start, row.syear_end);
        const existingStudent = existingStudentByKey.get(rowKey);

        const owner = existingStudent ?? latestByLrn.get(row.lrn_number);
        const mismatch = owner && describeIdentityMismatch(owner, row);
        if (mismatch) {
          failures.push(createFailure({ row: row.rowNumber, identifier: row.lrn_number, ...mismatch }));
          continue;
        }

        if (existingStudent) {
          // Identity matches apart from case or spacing: keep the stored spelling.
          const { fname, lname, sex } = existingStudent;
          Object.assign(payload, { fname, lname, sex });
          if (isImportedStudentUnchanged(existingStudent, payload)) {
            ids.push(existingStudent.student_id);
            unchanged += 1;
            continue;
          }

          const updatedStudent = await tx.student.update({
            where: { student_id: existingStudent.student_id },
            data: payload,
            select: { student_id: true },
          });
          ids.push(updatedStudent.student_id);
          replaced += 1;
          existingStudentByKey.set(rowKey, {
            ...existingStudent,
            ...payload,
            student_id: updatedStudent.student_id,
          });
          continue;
        }

        const createdStudent = await tx.student.create({
          data: payload,
          select: { student_id: true },
        });
        existingStudentByKey.set(rowKey, {
          ...payload,
          student_id: createdStudent.student_id,
        });
        ids.push(createdStudent.student_id);
        added += 1;
      }

      assertSomethingImportable({ added, replaced, unchanged }, failures);

      return { ids, added, replaced, unchanged };
    }, { timeout: 60000, maxWait: 10000 });

    const students = await prisma.student.findMany({
      where: { student_id: { in: importSummary.ids } },
      include: { grade_level: true },
      orderBy: [{ fname: "asc" }, { lname: "asc" }],
    });

    return {
      students,
      counts: {
        added: importSummary.added,
        replaced: importSummary.replaced,
        unchanged: importSummary.unchanged,
      },
      failures,
      warnings: [],
    };
  },

  async updateStudent(studentId, rawUpdateData = {}) {
    // Only these fields may be changed through this endpoint.
    const updateData = {};
    for (const field of ["fname", "lname", "sex", "lrn_number", "status"]) {
      if (rawUpdateData[field] !== undefined) updateData[field] = rawUpdateData[field];
    }
    for (const field of ["gl_id", "syear_start", "syear_end"]) {
      if (rawUpdateData[field] !== undefined) updateData[field] = Number(rawUpdateData[field]);
    }
    if (updateData.fname !== undefined) updateData.fname = toUpperCaseName(updateData.fname);
    if (updateData.lname !== undefined) updateData.lname = toUpperCaseName(updateData.lname);
    if (updateData.lrn_number !== undefined) {
      updateData.lrn_number = String(updateData.lrn_number).trim();
    }

    // Check if student exists
    const existingStudent = await prisma.student.findUnique({
      where: { student_id: studentId },
    });
    if (!existingStudent) {
      throw new Error("Student not found");
    }

    // Moving a student to a past school year is refused; unchanged old years stay editable.
    if (
      updateData.syear_start !== undefined &&
      updateData.syear_start !== existingStudent.syear_start &&
      updateData.syear_start < new Date().getFullYear()
    ) {
      throw new Error(SCHOOL_YEAR_PAST_MESSAGE);
    }

    // Check if new LRN is already taken by another student
    const targetLrn = updateData.lrn_number ?? existingStudent.lrn_number;
    const targetStart = updateData.syear_start ?? existingStudent.syear_start;
    const targetEnd = updateData.syear_end ?? existingStudent.syear_end;
    if (
      targetLrn !== existingStudent.lrn_number ||
      targetStart !== existingStudent.syear_start ||
      targetEnd !== existingStudent.syear_end
    ) {
      const duplicateLRN = await prisma.student.findFirst({
        where: {
          lrn_number: targetLrn,
          syear_start: targetStart,
          syear_end: targetEnd,
          student_id: { not: studentId },
        },
      });
      if (duplicateLRN) {
        throw new Error("A student with this LRN already exists for this school year");
      }
    }

    if (updateData.sex) {
      updateData.sex = normalizeSex(updateData.sex);
    }

    if (updateData.gl_id) {
      const gradeLevel = await prisma.gradeLevel.findUnique({
        where: { gl_id: updateData.gl_id },
      });

      if (!gradeLevel) {
        throw new Error("Grade level not found");
      }
    }

    const student = await prisma.student.update({
      where: { student_id: studentId },
      data: updateData,
      include: {
        grade_level: true,
      },
    });

    return student;
  },

  async deleteStudent(studentId) {
    // Check if student exists
    const existingStudent = await prisma.student.findUnique({
      where: { student_id: studentId },
    });
    if (!existingStudent) {
      throw new Error("Student not found");
    }

    await prisma.student.delete({
      where: { student_id: studentId },
    });

    return true;
  },

  async getStudentGrades(studentId) {
    // Check if student exists
    const existingStudent = await prisma.student.findUnique({
      where: { student_id: studentId },
    });
    if (!existingStudent) {
      throw new Error("Student not found");
    }

    const grades = await prisma.subjectRecordStudent.findMany({
      where: { student_id: studentId },
      include: {
        subject_record: {
          include: {
            teacher: {
              select: {
                user_id: true,
                fname: true,
                lname: true,
                roles: true,
              },
            },
          },
        },
      },
      orderBy: {
        subject_record: {
          subject_name: "asc",
        },
      },
    });

    return grades;
  },

  async getStudentAttendance(studentId) {
    // Check if student exists
    const existingStudent = await prisma.student.findUnique({
      where: { student_id: studentId },
    });
    if (!existingStudent) {
      throw new Error("Student not found");
    }

    const attendance = await prisma.attendanceRecord.findMany({
      where: { student_id: studentId },
      orderBy: {
        month: "asc",
      },
    });

    return attendance;
  },

  async exportQuarterlyGrades(studentId) {
  // Query student with full relations needed for report card
  const [student, principalRole] = await Promise.all([
    prisma.student.findUnique({
      where: { student_id: studentId },
      include: {
        grade_level: true,
        class_lists: {
          include: {
            class_list: {
              include: {
                grade_level: true,
                section:     true,
                adviser: {
                  select: { fname: true, lname: true },
                },
              },
            },
          },
        },
        subject_records: {
          include: { subject_record: true },
        },
        attendance_records: true,
      },
    }),

    // Query the school principal from user_roles
    prisma.userRole_Model.findFirst({
      where: { role: 'Principal' },
      include: {
        user: { select: { fname: true, lname: true } },
      },
    }),
  ]);

  if (!student) throw new Error('Student not found');

  const firstClass    = student.class_lists?.[0]?.class_list;
  const adviserUser   = firstClass?.adviser;
  const principalUser = principalRole?.user;

  const classInfo = firstClass
    ? {
        grade_level:    firstClass.grade_level?.grade_level ?? '',
        section_name:   firstClass.section?.section_name   ?? '',
        syear_start:    firstClass.syear_start,
        syear_end:      firstClass.syear_end,
        adviser_name:   adviserUser
          ? `${adviserUser.fname} ${adviserUser.lname}` : '',
        principal_name: principalUser
          ? `${principalUser.fname} ${principalUser.lname}` : '',
      }
    : {
        principal_name: principalUser
          ? `${principalUser.fname} ${principalUser.lname}` : '',
      };

  const gradeLevel = classInfo.grade_level ?? student.grade_level?.grade_level ?? '';
  const generator  = generateReportCard(gradeLevel);

  let buffer;
  if (generator) {
    const uint8 = await generator({ student, classInfo });
    buffer = Buffer.from(uint8);
  } else {
    buffer = buildStudentGradePdf({ student, classInfo });
  }

  return {
    fileName: `${sanitizeFileName(student.lname)}_${sanitizeFileName(student.fname)}_${sanitizeFileName(student.lrn_number)}_ReportCard.pdf`,
    contentType: 'application/pdf',
    buffer,
  };
},
};

const { wrapService } = require("../utils/cache");

// Reads are cached (args incl. user/roles are in the key); every other method clears the cache.
module.exports = wrapService(studentsService, {
  ns: "students",
  reads: {"lookupStudents":30000,"getSchoolYears":30000,"getAllStudents":30000,"getStudentById":30000,"getStudentGrades":30000,"getStudentAttendance":30000},
  pure: ["searchByLRN","canAccessStudent","canExportStudent","studentAccessFilter","exportQuarterlyGrades","getGroupedStudents"],
});
