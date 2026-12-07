const prisma = require("../config/database");
const { clampLimit } = require("../utils/pagination");
const { createNumberedCopies } = require("./copyNumbering");
const { checkBorrowEligibility } = require("./borrowEligibility");
const { startOfManilaDay, returnFine, isTyped } = require("./libraryFine");
const { loanStatusWhere, loanFields } = require("./libraryLoanStatus");
const { parseCopyCode } = require("./copyCodeSearch");

const LIBRARY_BORROWER_USER_ROLES = ["Teacher", "Admin", "Librarian", "Principal"];
const LIBRARY_BORROWER_ROLE_PRIORITY = ["Admin", "Principal", "Teacher", "Librarian"];

// Copy ID order: item id, then copy number (numeric). listCopies adds item_type desc first because
// the ItemType enum is declared Learning_Resource, Book, so desc puts Book (BK) before LR.
const COPY_ORDER = [{ item_id: "asc" }, { copy_code: "asc" }];

const MATERIAL_UPDATE_FIELDS = ["item_name", "author", "item_type", "category_id", "gl_id", "subject_id"];

const buildNameSearchFilters = (queryText) => {
  const nameTokens = String(queryText || "")
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean);

  if (nameTokens.length === 0) {
    return [];
  }

  return nameTokens.map((token) => ({
    OR: [
      { fname: { contains: token, mode: "insensitive" } },
      { lname: { contains: token, mode: "insensitive" } },
    ],
  }));
};

const assertAssignableCategory = async (category_id) => {
  const category = await prisma.category.findUnique({ where: { category_id } });
  if (!category) {
    throw new Error("Category not found");
  }
  if (category.status === "INACTIVE") {
    throw new Error("Category is inactive");
  }
};

const buildLoanSearch = (search) => {
  const text = String(search || "").trim();
  if (!text) return null;
  const nameFilters = buildNameSearchFilters(text);
  const byCode = parseCopyCode(text);
  return {
    OR: [
      ...(byCode ? [{ copy: byCode }] : []),
      { copy: { item: { item_name: { contains: text, mode: "insensitive" } } } },
      { student: { AND: nameFilters } },
      { student: { lrn_number: { contains: text } } },
      { user: { AND: nameFilters } },
    ],
  };
};

// Section comes from the latest class list, and only if it is for the student's current grade.
const toHistoryStudent = (student) => {
  if (!student) return student;
  const { class_lists, ...rest } = student;
  const latest = class_lists?.[0]?.class_list;
  return { ...rest, section: latest?.gl_id === rest.gl_id ? latest.section.section_name : null };
};

const libraryService = {
  async getAllMaterials({
    page = 1,
    limit = 10,
    item_type,
    category_id,
    grade_level,
    subject_id,
  }) {
    const skip = (parseInt(page) - 1) * clampLimit(limit);
    const take = clampLimit(limit);

    const where = {};
    if (item_type) {
      where.item_type = item_type;
    }
    if (category_id) {
      where.category_id = parseInt(category_id);
    }
    if (grade_level) {
      where.gl_id = parseInt(grade_level);
    }
    if (subject_id) {
      where.subject_id = parseInt(subject_id);
    }

    const [materials, total] = await Promise.all([
      prisma.learningMaterial.findMany({
        where,
        skip,
        take,
        include: {
          category: true,
          grade_level: true,
          subject: true,
          uploader: {
            select: {
              user_id: true,
              fname: true,
              lname: true,
            },
          },
          copies: { orderBy: COPY_ORDER },
        },
        orderBy: [{ item_name: "asc" }, { item_id: "asc" }],
      }),
      prisma.learningMaterial.count({ where }),
    ]);

    return {
      materials,
      pagination: {
        total,
        page: parseInt(page),
        limit: clampLimit(limit),
        totalPages: Math.ceil(total / clampLimit(limit)),
      },
    };
  },

  async getMaterialById(materialId, { includeLoans = false } = {}) {
    const material = await prisma.learningMaterial.findUnique({
      where: { item_id: materialId },
      include: {
        category: true,
        grade_level: true,
        subject: true,
        uploader: {
          select: {
            user_id: true,
            fname: true,
            lname: true,
          },
        },
        // Borrow records carry borrower details, so only library staff get them.
        copies: includeLoans
          ? {
              orderBy: COPY_ORDER,
              include: {
                borrow_records: {
                  include: {
                    student: true,
                    user: {
                      select: {
                        user_id: true,
                        fname: true,
                        lname: true,
                      },
                    },
                  },
                  orderBy: {
                    borrowed_at: "desc",
                  },
                },
              },
            }
          : { orderBy: COPY_ORDER },
      },
    });

    if (!material) {
      throw new Error("Material not found");
    }

    return material;
  },

  async createMaterial(materialData) {
    const {
      item_name,
      author,
      item_type,
      category_id,
      gl_id,
      uploaded_by,
      subject_id,
    } = materialData;

    // Check if uploader exists
    const uploader = await prisma.user.findUnique({
      where: { user_id: uploaded_by },
    });
    if (!uploader) {
      throw new Error("Uploader not found");
    }

    await assertAssignableCategory(category_id);

    // Check if grade level exists
    const gradeLevel = await prisma.gradeLevel.findUnique({
      where: { gl_id },
    });
    if (!gradeLevel) {
      throw new Error("Grade level not found");
    }

    if (subject_id !== undefined && subject_id !== null) {
      const subject = await prisma.subject.findFirst({
        where: {
          subject_id,
          deleted_at: null,
        },
      });
      if (!subject) {
        throw new Error("Subject not found");
      }
    }

    const material = await prisma.learningMaterial.create({
      data: {
        item_name,
        author,
        item_type,
        category_id,
        gl_id,
        uploaded_by,
        subject_id,
      },
      include: {
        category: true,
        grade_level: true,
        subject: true,
        uploader: {
          select: {
            user_id: true,
            fname: true,
            lname: true,
          },
        },
      },
    });

    return material;
  },

  async updateMaterial(materialId, body) {
    const updateData = Object.fromEntries(
      MATERIAL_UPDATE_FIELDS.filter((key) => body[key] !== undefined).map((key) => [key, body[key]]),
    );

    // Check if material exists
    const existingMaterial = await prisma.learningMaterial.findUnique({
      where: { item_id: materialId },
    });
    if (!existingMaterial) {
      throw new Error("Material not found");
    }

    // Keeping the current category is allowed even after it was made inactive.
    if (
      updateData.category_id !== undefined &&
      Number(updateData.category_id) !== existingMaterial.category_id
    ) {
      await assertAssignableCategory(updateData.category_id);
    }

    if (updateData.gl_id !== undefined) {
      const gradeLevel = await prisma.gradeLevel.findUnique({
        where: { gl_id: updateData.gl_id },
      });
      if (!gradeLevel) {
        throw new Error("Grade level not found");
      }
    }

    if (Object.prototype.hasOwnProperty.call(updateData, "subject_id")) {
      if (updateData.subject_id === null) {
        // Allow clearing the subject assignment.
      } else {
        const subject = await prisma.subject.findFirst({
          where: {
            subject_id: updateData.subject_id,
            deleted_at: null,
          },
        });
        if (!subject) {
          throw new Error("Subject not found");
        }
      }
    }

    const material = await prisma.learningMaterial.update({
      where: { item_id: materialId },
      data: updateData,
      include: {
        category: true,
        grade_level: true,
        subject: true,
        uploader: {
          select: {
            user_id: true,
            fname: true,
            lname: true,
          },
        },
      },
    });

    return material;
  },

  async deleteMaterial(materialId) {
    // Check if material exists
    const existingMaterial = await prisma.learningMaterial.findUnique({
      where: { item_id: materialId },
    });
    if (!existingMaterial) {
      throw new Error("Material not found");
    }

    await prisma.learningMaterial.delete({
      where: { item_id: materialId },
    });

    return true;
  },

  async addCopies({ item_id, quantity }) {
    const copies = await createNumberedCopies(item_id, quantity);
    return { added: copies.length };
  },

  async addCopy({ item_id, condition }) {
    const [copy] = await createNumberedCopies(item_id, 1, condition);
    return copy;
  },

  /** Lists copies with their title, for the Lost/Given maintenance tab. */
  async listCopies({ item_type, status, search, page = 1, limit = 10 }) {
    const where = {};
    if (status) where.status = status;
    if (item_type) where.item = { item_type };
    const text = String(search || "").trim();
    if (text) {
      const byCode = parseCopyCode(text);
      if (byCode) Object.assign(where, byCode);
      else where.item = { ...where.item, item_name: { contains: text, mode: "insensitive" } };
    }
    const take = clampLimit(limit);
    const skip = (parseInt(page) - 1) * take;
    const [copies, total] = await Promise.all([
      prisma.materialCopy.findMany({
        where,
        include: { item: { select: { item_id: true, item_name: true, item_type: true } } },
        orderBy: [{ item: { item_type: "desc" } }, ...COPY_ORDER],
        skip,
        take,
      }),
      prisma.materialCopy.count({ where }),
    ]);
    return {
      copies,
      pagination: { total, page: parseInt(page), limit: take, totalPages: Math.ceil(total / take) },
    };
  },

  async updateCopyStatus(copyId, updateData) {
    const { status, condition } = updateData;

    // Check if copy exists
    const existingCopy = await prisma.materialCopy.findUnique({
      where: { copy_id: copyId },
    });
    if (!existingCopy) {
      throw new Error("Material copy not found");
    }

    if (existingCopy.status === "GIVEN" && status !== "GIVEN") {
      throw new Error("This copy has been given away and cannot be restored.");
    }

    return prisma.$transaction(async (tx) => {
      // Update first: it locks the copy row, so a concurrent borrow cannot slip past the loan check.
      const copy = await tx.materialCopy.update({
        where: { copy_id: copyId },
        data: { status, condition },
      });
      const openLoans = await tx.materialBorrowRecord.count({
        where: { copy_id: copyId, returned_at: null },
      });
      if (status === "AVAILABLE" && openLoans > 0 && existingCopy.status === "LOST") {
        // Found: the lost loan closes; its recorded fine stays.
        await tx.materialBorrowRecord.updateMany({
          where: { copy_id: copyId, returned_at: null },
          data: { returned_at: new Date() },
        });
      } else if (status === "AVAILABLE" && openLoans > 0) {
        throw new Error("This copy has an open loan. Return it instead.");
      }
      if (status === "BORROWED" && openLoans === 0) {
        throw new Error("This copy has no open loan. Borrow it instead.");
      }
      return copy;
    });
  },

  async borrowMaterial(borrowData) {
    const { copy_id, student_id, user_id, due_at } = borrowData;

    // Check if copy exists and is available
    const copy = await prisma.materialCopy.findUnique({
      where: { copy_id },
    });
    if (!copy) {
      throw new Error("Material copy not found");
    }
    if (copy.status !== "AVAILABLE") {
      throw new Error("Material copy is not available for borrowing");
    }

    const hasStudentBorrower = Boolean(student_id);
    const hasUserBorrower = Boolean(user_id);

    if ((hasStudentBorrower && hasUserBorrower) || (!hasStudentBorrower && !hasUserBorrower)) {
      throw new Error("A valid borrower is required");
    }

    if (hasStudentBorrower) {
      const student = await prisma.student.findUnique({
        where: { student_id },
        include: {
          class_lists: { select: { class_list: { select: { syear_start: true } } } },
        },
      });
      if (!student) {
        throw new Error("Student not found");
      }
      const eligibility = checkBorrowEligibility([
        student.syear_start,
        ...student.class_lists.map((cls) => cls.class_list.syear_start),
      ]);
      if (!eligibility.allowed) {
        throw new Error(eligibility.message);
      }
    }

    if (hasUserBorrower) {
      const user = await prisma.user.findFirst({
        where: {
          user_id,
          roles: {
            some: {
              role: {
                in: LIBRARY_BORROWER_USER_ROLES,
              },
            },
          },
        },
      });
      if (!user) {
        throw new Error("User not found");
      }
    }

    // Calculate due date (1 week from now if not provided)
    const dueDate = due_at
      ? new Date(due_at)
      : new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

    // Create borrow record
    return prisma.$transaction(async (tx) => {
      // Claim the copy atomically; only one concurrent borrow can flip it from AVAILABLE.
      const claimed = await tx.materialCopy.updateMany({
        where: { copy_id, status: "AVAILABLE" },
        data: { status: "BORROWED" },
      });
      if (claimed.count === 0) {
        throw new Error("Material copy is not available for borrowing");
      }

      const record = await tx.materialBorrowRecord.create({
        data: {
          copy_id,
          student_id,
          user_id,
          due_at: dueDate,
        },
        include: {
          copy: {
            include: {
              item: true,
            },
          },
          student: true,
          user: {
            select: {
              user_id: true,
              fname: true,
              lname: true,
            },
          },
        },
      });

      return record;
    });
  },

  async returnMaterial(borrowId, returnData) {
    const { penalty_cost, remarks } = returnData;

    // Check if borrow record exists
    const existingRecord = await prisma.materialBorrowRecord.findUnique({
      where: { mbr_id: borrowId },
      include: { copy: { select: { status: true } } },
    });
    if (!existingRecord) {
      throw new Error("Borrow record not found");
    }

    // Check if material has already been returned
    if (existingRecord.returned_at) {
      throw new Error("Material has already been returned");
    }

    if (existingRecord.copy.status === "LOST" || existingRecord.copy.status === "GIVEN") {
      throw new Error("This item is marked lost or given and cannot be returned. Use Manage Lost/Given Items.");
    }

    const returnedAt = new Date();
    const fine = returnFine(existingRecord.due_at, penalty_cost, returnedAt);

    return prisma.$transaction(async (tx) => {
      const closed = await tx.materialBorrowRecord.updateMany({
        where: { mbr_id: borrowId, returned_at: null },
        data: {
          returned_at: returnedAt,
          penalty_cost: fine,
          remarks,
        },
      });
      if (closed.count === 0) {
        throw new Error("Material has already been returned");
      }

      const record = await tx.materialBorrowRecord.findUnique({
        where: { mbr_id: borrowId },
        include: {
          copy: true,
          student: true,
          user: {
            select: {
              user_id: true,
              fname: true,
              lname: true,
            },
          },
        },
      });

      // Never resurrect a copy a concurrent librarian just marked lost/given.
      await tx.materialCopy.updateMany({
        where: { copy_id: record.copy_id, status: { notIn: ["LOST", "GIVEN"] } },
        data: { status: "AVAILABLE" },
      });

      return record;
    });
  },

  /** Marks an open loan's copy lost and records the fine to charge, if any. */
  async markLoanLost(borrowId, { penalty_cost, remarks } = {}) {
    const record = await prisma.materialBorrowRecord.findUnique({
      where: { mbr_id: borrowId },
      include: { copy: { select: { status: true } } },
    });
    if (!record) throw new Error("Borrow record not found");
    if (record.returned_at) throw new Error("Material has already been returned");
    if (record.copy.status === "LOST" || record.copy.status === "GIVEN") {
      throw new Error("Material has already been marked lost or given");
    }
    const data = { remarks };
    if (isTyped(penalty_cost)) data.penalty_cost = penalty_cost;
    return prisma.$transaction(async (tx) => {
      // Conditional write: a concurrent return must not be overwritten by a stale "lost" mark.
      const marked = await tx.materialBorrowRecord.updateMany({ where: { mbr_id: borrowId, returned_at: null }, data });
      if (marked.count === 0) throw new Error("Material has already been returned");
      await tx.materialCopy.update({ where: { copy_id: record.copy_id }, data: { status: "LOST" } });
      return tx.materialBorrowRecord.findUnique({ where: { mbr_id: borrowId }, include: { copy: true } });
    });
  },

  async getBorrowHistory({
    page,
    limit,
    student_id,
    user_id,
    status,
    copy_status,
    loan_status,
    search,
    item_type,
    category_id,
    subject_id,
    grade_level,
  }) {
    const skip = (parseInt(page) - 1) * clampLimit(limit);
    const take = clampLimit(limit);

    const where = {};
    if (student_id) {
      where.student_id = parseInt(student_id);
    }
    if (user_id) {
      where.user_id = parseInt(user_id);
    }

    if (status === "borrowed") {
      where.returned_at = null;
    } else if (status === "returned") {
      where.returned_at = { not: null };
    } else if (status === "overdue") {
      where.returned_at = null;
      where.due_at = { lt: startOfManilaDay() };
    }

    // Collected under AND so these filters never overwrite the ones above.
    const filters = [];
    if (copy_status) {
      filters.push({ copy: { status: copy_status } });
    }
    const byLoanStatus = loanStatusWhere(loan_status);
    filters.push(byLoanStatus.record);
    if (byLoanStatus.copy) {
      filters.push({ copy: byLoanStatus.copy });
    }
    const item = {};
    if (item_type) item.item_type = item_type;
    if (category_id) item.category_id = parseInt(category_id);
    if (subject_id) item.subject_id = parseInt(subject_id);
    if (grade_level) item.gl_id = parseInt(grade_level);
    if (Object.keys(item).length > 0) {
      filters.push({ copy: { item } });
    }
    const bySearch = buildLoanSearch(search);
    if (bySearch) {
      filters.push(bySearch);
    }
    where.AND = filters;

    const [records, total] = await Promise.all([
      prisma.materialBorrowRecord.findMany({
        where,
        skip,
        take,
        include: {
          copy: {
            include: {
              item: {
                include: {
                  category: true,
                  subject: true,
                },
              },
            },
          },
          student: {
            include: {
              class_lists: {
                include: { class_list: { include: { section: true } } },
                orderBy: { class_list: { syear_start: "desc" } },
                take: 1,
              },
            },
          },
          user: {
            select: {
              user_id: true,
              fname: true,
              lname: true,
            },
          },
        },
        orderBy: [{ borrowed_at: "desc" }, { mbr_id: "desc" }],
      }),
      prisma.materialBorrowRecord.count({ where }),
    ]);

    return {
      records: records.map((record) => ({
        ...record,
        student: toHistoryStudent(record.student),
        ...loanFields(record),
      })),
      pagination: {
        total,
        page: parseInt(page),
        limit: clampLimit(limit),
        totalPages: Math.ceil(total / clampLimit(limit)),
      },
    };
  },

  async getAllCategories() {
    const categories = await prisma.category.findMany({
      orderBy: {
        category_name: "asc",
      },
    });

    return categories;
  },

  async createCategory(categoryName) {
    // Check if category name already exists
    const existingCategory = await prisma.category.findFirst({
      where: { category_name: categoryName },
    });
    if (existingCategory) {
      throw new Error("Category already exists");
    }

    const category = await prisma.category.create({
      data: {
        category_name: categoryName,
      },
    });

    return category;
  },

  async updateCategory(categoryId, { category_name, status }) {
    const existingCategory = await prisma.category.findUnique({
      where: { category_id: categoryId },
    });
    if (!existingCategory) {
      throw new Error("Category not found");
    }

    const duplicateCategory =
      category_name !== undefined &&
      (await prisma.category.findFirst({
        where: {
          category_name,
          NOT: {
            category_id: categoryId,
          },
        },
      }));
    if (duplicateCategory) {
      throw new Error("Category already exists");
    }

    return prisma.category.update({
      where: { category_id: categoryId },
      data: { category_name, status },
    });
  },

  async getAllSubjects() {
    return prisma.subject.findMany({
      where: {
        deleted_at: null,
      },
      select: {
        subject_id: true,
        name: true,
      },
      orderBy: {
        name: "asc",
      },
    });
  },

  async lookupBorrowers(queryText) {
    const normalizedQuery = String(queryText || "").trim();
    if (!normalizedQuery) {
      return [];
    }

    const nameFilters = buildNameSearchFilters(normalizedQuery);
    const isNumericLookup = /^\d+$/.test(normalizedQuery);

    const [students, users] = await Promise.all([
      prisma.student.findMany({
        where: isNumericLookup
          ? {
              lrn_number: {
                startsWith: normalizedQuery,
              },
            }
          : {
              AND: nameFilters,
            },
        select: {
          student_id: true,
          fname: true,
          lname: true,
          lrn_number: true,
          syear_start: true,
          grade_level: {
            select: {
              grade_level: true,
            },
          },
        },
        // A student has one row per school year: newest first so the dedupe below keeps the latest.
        orderBy: [{ syear_start: "desc" }, { lname: "asc" }, { fname: "asc" }, { lrn_number: "asc" }],
        take: 50,
      }),
      prisma.user.findMany({
        where: isNumericLookup
          ? {
              user_id: -1,
            }
          : {
              AND: nameFilters,
              roles: {
                some: {
                  role: {
                    in: LIBRARY_BORROWER_USER_ROLES,
                  },
                },
              },
            },
        select: {
          user_id: true,
          fname: true,
          lname: true,
          roles: {
            select: {
              role: true,
            },
          },
        },
        orderBy: [{ lname: "asc" }, { fname: "asc" }],
        take: 10,
      }),
    ]);

    const seenLrns = new Set();
    const latestStudents = students
      .filter((student) => {
        if (!student.lrn_number) return true;
        if (seenLrns.has(student.lrn_number)) return false;
        seenLrns.add(student.lrn_number);
        return true;
      })
      .sort((a, b) => a.lname.localeCompare(b.lname) || a.fname.localeCompare(b.fname))
      .slice(0, 10);

    return [
      ...latestStudents.map((student) => ({
        type: "student",
        id: student.student_id,
        display_name: `${student.fname} ${student.lname}`,
        student_id: student.student_id,
        grade_level: student.grade_level?.grade_level ?? null,
        meta: student.lrn_number ? `LRN: ${student.lrn_number}` : null,
      })),
      ...users.map((user) => {
        const sortedRoles = user.roles
          .map((role) => role.role)
          .filter((role) => LIBRARY_BORROWER_USER_ROLES.includes(role))
          .sort(
            (left, right) =>
              LIBRARY_BORROWER_ROLE_PRIORITY.indexOf(left) -
              LIBRARY_BORROWER_ROLE_PRIORITY.indexOf(right),
          );

        return {
        type: "user",
        id: user.user_id,
        display_name: `${user.fname} ${user.lname}`,
        user_id: user.user_id,
        roles: sortedRoles,
        role_label: sortedRoles[0] ?? "User",
        meta: null,
      };
      }),
    ];
  },
};

const { wrapService } = require("../utils/cache");

// Reads are cached (args incl. user/roles are in the key); every other method clears the cache.
module.exports = wrapService(libraryService, {
  ns: "library",
  reads: {"getAllMaterials":30000,"getMaterialById":30000,"listCopies":30000,"getBorrowHistory":30000,"lookupBorrowers":30000,"getAllCategories":600000,"getAllSubjects":600000},
  pure: [],
});
