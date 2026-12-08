const prisma = require("../config/database");
const { clampLimit } = require("../utils/pagination");
const { loanFields } = require("./libraryLoanStatus");
const { toTitleCaseName } = require("../utils/titleCase");
const { withSchedule, fromDbTime } = require("../utils/subjectSchedule");
const {
  deleteFileQuietly,
  deleteOrphanedFiles,
  refreshSignedUrl,
  PARENT_DOC_URL_TTL_SECONDS,
} = require("../utils/supabaseStorage");
const {
  sendParentVerifiedEmail,
  sendParentDeniedEmail,
  sendParentNeedsRevisionEmail,
  sendParentRevokedEmail,
} = require("../utils/emailUtil");
const { queueEmail, queueFileCleanup } = require("./jobs.service");
const { reviewScopeWhere, validateDecision, nextStatus } = require("./parents.rules");

// Fire-and-forget (retry once, log failures): emails/storage cleanup must not block or fail the response.

const REGISTRATION_DETAIL_INCLUDE = {
  parent: {
    select: {
      user_id: true,
      fname: true,
      lname: true,
      email: true,
      contact_num: true,
      address: true,
    },
  },
  students: {
    include: { student: { include: { grade_level: true } } },
  },
  files: { include: { file: true } },
  verifier: { select: { user_id: true, fname: true, lname: true } },
};

const fullName = (u) => `${u?.fname || ""} ${u?.lname || ""}`.trim();
// Pending registrations are kept for 7 days so admins and parents
// can review the submitted files before the record is auto-purged.
const PENDING_REGISTRATION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * File → User relationship (from schema):
 *
 *   File.uploaded_by  (Int, FK) ──► User.user_id  (PK)
 *   User.files        (File[])  ◄── uploaded_by relation
 *
 * ParentChildFile joins File and ParentRegistration:
 *   ParentChildFile.file_id (FK) ──► File.file_id
 *   ParentChildFile.pr_id   (FK) ──► ParentRegistration.pr_id
 *
 * Required creation order (enforced in verifyRegistrationOTP):
 *   1. User must exist before File rows         (File.uploaded_by FK)
 *   2. File rows must exist before ParentChildFile (file_id FK)
 *   3. ParentRegistration must exist before ParentChildFile (pr_id FK)
 *
 * Note: createFiles has been moved to users.service.js as it is a
 * general user-scoped file operation, not specific to parent registration.
 */

const parentsService = {
  // A VERIFIED registration grants access to every Student record sharing the
  // registered child's lrn_number (one record per school year).
  async getAccessibleLrns(parent_id) {
    const registered = await prisma.parentRegistrationStudent.findMany({
      where: { registration: { parent_id, status: "VERIFIED" } },
      select: { student: { select: { lrn_number: true } } },
    });
    return [...new Set(registered.map((r) => r.student.lrn_number))];
  },

  async assertChildAccess(parent_id, student_id) {
    const [lrns, student] = await Promise.all([
      parentsService.getAccessibleLrns(parent_id),
      prisma.student.findUnique({
        where: { student_id },
        select: { lrn_number: true },
      }),
    ]);
    if (!student || !lrns.includes(student.lrn_number)) throw new Error("Access denied to this student record");
  },

  async purgeExpiredPendingRegistrations() {
    const cutoff = new Date(Date.now() - PENDING_REGISTRATION_TTL_MS);
    const expiredRegistrations = await prisma.parentRegistration.findMany({
      where: {
        OR: [
          { status: "PENDING", submitted_at: { lte: cutoff } },
          // Unanswered revision requests expire 7 days after the request.
          { status: "NEEDS_REVISION", verified_at: { lte: cutoff } },
        ],
      },
      include: {
        parent: {
          include: {
            roles: true,
            _count: {
              select: {
                parent_registrations: true,
              },
            },
          },
        },
        files: {
          include: {
            file: true,
          },
        },
      },
    });

    if (expiredRegistrations.length === 0) {
      return 0;
    }

    for (const registration of expiredRegistrations) {
      try {
        // Remove file rows first (File.uploaded_by blocks user deletion) but keep
        // the storage objects until the registration/user delete has committed.
        const pathsToRemove = await parentsService.deleteRegistrationFiles(
          registration.files || [],
          { deferStorage: true },
        );

        const shouldDeleteParentUser =
          registration.parent &&
          registration.parent.account_status === "Inactive" &&
          registration.parent.roles.length === 1 &&
          registration.parent.roles[0].role === "Parent" &&
          registration.parent._count.parent_registrations === 1;

        if (shouldDeleteParentUser) {
          await prisma.user.delete({
            where: { user_id: registration.parent.user_id },
          });
          if (registration.parent.photo_path) {
            pathsToRemove.push(registration.parent.photo_path);
          }
        } else {
          await prisma.parentRegistration.delete({
            where: { pr_id: registration.pr_id },
          });
        }

        await Promise.all(
          pathsToRemove.map((filePath) =>
            deleteFileQuietly(filePath, "parents.service"),
          ),
        );
      } catch (error) {
        // One bad registration must not block the rest of the purge.
        console.error(
          `[purgeExpiredPendingRegistrations] Failed purging PR_ID ${registration.pr_id}: ${error.message}`,
        );
      }
    }

    return expiredRegistrations.length;
  },

  async refreshRegistrationFileUrls(registration) {
    const refreshedFiles = await Promise.all(
      (registration.files || []).map(async (entry) => ({
        ...entry,
        file: {
          ...entry.file,
          file_path: await refreshSignedUrl(entry.file.file_path, PARENT_DOC_URL_TTL_SECONDS),
        },
      })),
    );

    return {
      ...registration,
      files: refreshedFiles,
    };
  },

  /**
   * Unlink the given ParentChildFile entries, then delete File rows (and their
   * storage objects) no longer referenced elsewhere. Storage deletion is
   * best-effort. Returns the paths of deleted File rows.
   */
  async deleteRegistrationFiles(fileRecords = [], { deferStorage = false } = {}) {
    if (!fileRecords.length) return [];

    await prisma.parentChildFile.deleteMany({
      where: { pcf_id: { in: fileRecords.map((entry) => entry.pcf_id) } },
    });

    return deleteOrphanedFiles(
      prisma,
      fileRecords.map((entry) => entry.file_id),
      "parents.service",
      { deferStorage },
    );
  },

  async submitRegistration({ parent_id, student_ids, file_ids }) {
    const parsedStudentIds = (student_ids || []).map((id) => parseInt(id, 10));
    const parsedFileIds = (file_ids || []).map((id) => parseInt(id, 10));

    // Independent validation reads run together; errors are checked in the original order.
    const [parent, duplicateStudentRegistration, students, files] = await Promise.all([
      prisma.user.findUnique({ where: { user_id: parent_id }, select: { user_id: true } }),
      prisma.parentRegistration.findFirst({
        where: {
          parent_id,
          status: { in: ["PENDING", "VERIFIED", "NEEDS_REVISION"] },
          students: { some: { student_id: { in: parsedStudentIds } } },
        },
        select: { pr_id: true },
      }),
      prisma.student.findMany({
        where: { student_id: { in: parsedStudentIds } },
        select: { student_id: true },
      }),
      parsedFileIds.length > 0
        ? prisma.file.findMany({
            where: { file_id: { in: parsedFileIds } },
            select: { file_id: true },
          })
        : [],
    ]);

    if (!parent) throw new Error("Parent not found");
    if (duplicateStudentRegistration) {
      throw new Error("One or more students already have an active or pending registration under your account");
    }
    if (students.length !== parsedStudentIds.length) {
      throw new Error("One or more students not found");
    }
    if (files.length !== parsedFileIds.length) {
      throw new Error("One or more files not found");
    }

    // ParentRegistration and ParentChildFile rows created together.
    // File rows must already exist (from usersService.createFiles) because
    // ParentChildFile.file_id is a FK referencing File.file_id.
    const registration = await prisma.parentRegistration.create({
      data: {
        parent_id,
        students: {
          create: parsedStudentIds.map((studentId) => ({
            student_id: studentId,
          })),
        },
        files:
          parsedFileIds.length > 0
            ? { create: parsedFileIds.map((fileId) => ({ file_id: fileId })) }
            : undefined,
      },
      include: {
        students: { include: { student: true } },
        files: { include: { file: true } },
      },
    });

    return registration;
  },

  /**
   * Shared review guard: loads the registration only if `user` may review it
   * (see reviewScopeWhere). Used by list (as a filter), get, verify and revoke.
   * Out-of-scope registrations look like "not found" to avoid leaking existence.
   */
  async findReviewableRegistration(user, pr_id, include) {
    const scope = reviewScopeWhere(user);
    if (!scope) throw new Error("Insufficient permissions");
    const registration = await prisma.parentRegistration.findFirst({
      where: { AND: [{ pr_id }, scope] },
      include,
    });
    if (!registration) throw new Error("Registration not found");
    return registration;
  },

  async getAllRegistrations({ page, limit, status, user }) {
    const skip = (parseInt(page) - 1) * clampLimit(limit);
    const take = clampLimit(limit);

    const scope = reviewScopeWhere(user);
    if (!scope) throw new Error("Insufficient permissions");
    const where = status ? { AND: [{ status }, scope] } : scope;

    const [registrations, total] = await Promise.all([
      prisma.parentRegistration.findMany({
        where,
        skip,
        take,
        include: REGISTRATION_DETAIL_INCLUDE,
        orderBy: [{ submitted_at: "desc" }, { pr_id: "desc" }],
      }),
      prisma.parentRegistration.count({ where }),
    ]);

    const refreshedRegistrations = await Promise.all(
      registrations.map((registration) =>
        parentsService.refreshRegistrationFileUrls(registration),
      ),
    );

    return {
      registrations: refreshedRegistrations,
      pagination: {
        total,
        page: parseInt(page),
        limit: clampLimit(limit),
        totalPages: Math.ceil(total / clampLimit(limit)),
      },
    };
  },

  // The owner may always read their own registration; anyone else must pass
  // the review guard.
  async getRegistrationById(registrationId, user) {
    const own = await prisma.parentRegistration.findFirst({
      where: { pr_id: registrationId, parent_id: user.user_id },
      include: REGISTRATION_DETAIL_INCLUDE,
    });
    const registration =
      own ??
      (await parentsService.findReviewableRegistration(
        user,
        registrationId,
        REGISTRATION_DETAIL_INCLUDE,
      ));
    return parentsService.refreshRegistrationFileUrls(registration);
  },

  // NEEDS_REVISION -> PENDING. Previously uploaded files are kept; the new
  // uploads are added. Revision flags and remarks are cleared.
  async resubmitRegistration({ pr_id, parent_id, file_ids, profile = {} }) {
    const registration = await prisma.parentRegistration.findUnique({
      where: { pr_id },
      select: { parent_id: true, status: true, missing_documents: true },
    });

    if (!registration) throw new Error("Registration not found");
    if (registration.parent_id !== parent_id) {
      throw new Error("Access denied: You do not own this registration");
    }
    if (!nextStatus(registration.status, "resubmit")) {
      throw new Error("Only registrations that need revision can be resubmitted");
    }
    // Uploads are required only for documents the reviewer marked missing/invalid.
    const required = (registration.missing_documents || []).length;
    if ((file_ids?.length ?? 0) < required) {
      throw new Error("Upload a file for each document marked missing or invalid");
    }

    // Only the profile fields the parent is allowed to correct on resubmission.
    const profileData = {};
    for (const field of ["fname", "lname", "contact_num", "address"]) {
      if (typeof profile[field] === "string" && profile[field].trim()) {
        const value = profile[field].trim();
        profileData[field] = field === "fname" || field === "lname" ? toTitleCaseName(value) : value;
      }
    }

    return prisma.$transaction(async (tx) => {
      // Claim the transition atomically so a double submit cannot apply twice.
      const claimed = await tx.parentRegistration.updateMany({
        where: { pr_id, status: "NEEDS_REVISION" },
        data: {
          status: "PENDING",
          remarks: null,
          missing_documents: [],
          submitted_at: new Date(),
        },
      });
      if (claimed.count === 0) {
        throw new Error("Only registrations that need revision can be resubmitted");
      }

      if (Object.keys(profileData).length > 0) {
        await tx.user.update({ where: { user_id: parent_id }, data: profileData });
      }

      return tx.parentRegistration.update({
        where: { pr_id },
        data: {
          files: { create: (file_ids || []).map((fileId) => ({ file_id: fileId })) },
        },
        include: {
          students: { include: { student: true } },
          files: { include: { file: true } },
        },
      });
    });
  },

  // Turn a VERIFIED registration into DENIED (final). Parent access checks
  // require status VERIFIED, so access to the students' records stops immediately.
  async revokeRegistration({ pr_id, remarks, user }) {
    const existing = await parentsService.findReviewableRegistration(user, pr_id);
    if (!nextStatus(existing.status, "revoke")) {
      throw new Error("Only verified registrations can be revoked");
    }

    // Status change and email job commit together: neither can exist without the other.
    const registration = await prisma.$transaction(async (tx) => {
      const claimed = await tx.parentRegistration.updateMany({
        where: { pr_id, status: "VERIFIED" },
        data: {
          status: "DENIED",
          remarks,
          missing_documents: [],
          verified_by: user.user_id,
          verified_at: new Date(),
        },
      });
      if (claimed.count === 0) {
        throw new Error("Only verified registrations can be revoked");
      }

      const updated = await tx.parentRegistration.findUnique({
        where: { pr_id },
        include: {
          parent: {
            select: { user_id: true, fname: true, lname: true, email: true },
          },
          students: { include: { student: true } },
        },
      });

      if (updated.parent?.email) {
        await queueEmail(
          "parent_revoked",
          { pr_id, email: updated.parent.email, parentName: fullName(updated.parent), remarks },
          { tx },
        );
      }
      return updated;
    });

    return registration;
  },

  // PENDING -> VERIFIED | NEEDS_REVISION | DENIED.
  async verifyRegistration({ pr_id, status, remarks, missing_documents, user }) {
    validateDecision({ status, remarks, missing_documents });

    const existingRegistration = await parentsService.findReviewableRegistration(user, pr_id, {
      parent: { select: { account_status: true } },
      files: { include: { file: true } },
    });
    if (!nextStatus(existingRegistration.status, status)) {
      throw new Error("Registration has already been processed");
    }

    // Claim the PENDING -> decision transition atomically so concurrent reviews cannot both
    // succeed. The account activation and the queued jobs commit in the same transaction.
    const registration = await prisma.$transaction(async (tx) => {
      const claimed = await tx.parentRegistration.updateMany({
        where: { pr_id, status: "PENDING" },
        data: {
          status,
          remarks: remarks?.trim() || null,
          missing_documents: status === "NEEDS_REVISION" ? [...new Set(missing_documents)] : [],
          verified_by: user.user_id,
          verified_at: new Date(),
        },
      });
      if (claimed.count === 0) {
        throw new Error("Registration has already been processed");
      }

      const updated = await tx.parentRegistration.findUnique({
        where: { pr_id },
        include: {
          parent: {
            select: {
              user_id: true,
              fname: true,
              lname: true,
              email: true,
              account_status: true,
            },
          },
          students: { include: { student: true } },
        },
      });

      if (status === "VERIFIED" && updated.parent) {
        await tx.user.update({
          where: { user_id: updated.parent.user_id },
          data: { account_status: "Active" },
        });
      }

      // Final decisions drop the documents; NEEDS_REVISION keeps them for re-review.
      if (status === "VERIFIED" || status === "DENIED") {
        const files = (existingRegistration.files || []).map(({ pcf_id, file_id }) => ({ pcf_id, file_id }));
        if (files.length) await queueFileCleanup(files, { tx });
      }

      const email = updated.parent?.email;
      const base = { pr_id, email, parentName: fullName(updated.parent) };
      if (email && status === "VERIFIED") {
        await queueEmail(
          "parent_verified",
          {
            ...base,
            studentNames: updated.students.map((s) => fullName(s.student)),
            wasAlreadyActive: existingRegistration.parent?.account_status === "Active",
          },
          { tx },
        );
      }
      if (email && status === "DENIED") {
        await queueEmail("parent_denied", { ...base, remarks }, { tx });
      }
      if (email && status === "NEEDS_REVISION") {
        await queueEmail(
          "parent_needs_revision",
          { ...base, remarks, missingDocuments: updated.missing_documents },
          { tx },
        );
      }
      return updated;
    });

    return registration;
  },

  async getMyChildren(parentId) {
    const [parent, lrns] = await Promise.all([
      prisma.user.findUnique({ where: { user_id: parentId }, select: { user_id: true } }),
      parentsService.getAccessibleLrns(parentId),
    ]);
    if (!parent) throw new Error("Parent not found");
    if (lrns.length === 0) return [];

    const students = await prisma.student.findMany({
      where: { lrn_number: { in: lrns } },
      include: {
        grade_level: true,
        // Section & adviser come from ClassList, not directly on Student
        class_lists: {
          take: 1,
          orderBy: { class_list: { syear_start: "desc" } },
          include: {
            class_list: {
              include: {
                section: true,
                adviser: {
                  select: { user_id: true, fname: true, lname: true },
                },
              },
            },
          },
        },
      },
      orderBy: [{ lrn_number: "asc" }, { syear_start: "desc" }],
    });

    return students.map((student) => {
      // Lift section & adviser from the most recent ClassList entry
      const latestClassList = student.class_lists?.[0]?.class_list ?? null;
      return {
        ...student,
        section: latestClassList
          ? {
              section_name: latestClassList.section?.section_name ?? null,
              adviser: latestClassList.adviser ?? null,
            }
          : null,
      };
    });
  },

  async getChildGrades({ parent_id, student_id }) {
    await parentsService.assertChildAccess(parent_id, student_id);

    return prisma.subjectRecordStudent.findMany({
      where: { student_id },
      include: {
        subject_record: {
          include: {
            teacher: { select: { user_id: true, fname: true, lname: true } },
          },
        },
      },
      orderBy: {
        subject_record: {
          subject_name: "asc",
        },
      },
    });
  },

  async getChildAttendance({ parent_id, student_id }) {
    await parentsService.assertChildAccess(parent_id, student_id);

    return prisma.attendanceRecord.findMany({
      where: { student_id },
      orderBy: { month: "asc" },
    });
  },

  async getChildSchedule({ parent_id, student_id }) {
    await parentsService.assertChildAccess(parent_id, student_id);

    // Find the class list the student is currently in
    // A student has one class per school year; show the latest one.
    const studentEnrollment = await prisma.classListStudent.findFirst({
      where: { student_id },
      orderBy: { class_list: { syear_start: "desc" } },
      include: {
        class_list: {
          include: {
            section: true,
            grade_level: true,
            breaks: { orderBy: { time_start: "asc" } },
            subject_records: {
              include: {
                subject_record: {
                  include: {
                    days: true,
                    teacher: { select: { user_id: true, fname: true, lname: true } },
                    subject: true,
                  },
                },
              },
            },
          },
        },
      },
    });

    const classList = studentEnrollment?.class_list;
    if (!classList) return null;
    return {
      ...classList,
      breaks: classList.breaks.map((b) => ({
        kind: b.kind,
        time_start: fromDbTime(b.time_start),
        time_end: fromDbTime(b.time_end),
      })),
      subject_records: classList.subject_records.map((entry) => ({
        ...entry,
        subject_record: withSchedule(entry.subject_record),
      })),
    };
  },

  async getMyRegistrations(parentId) {
    const registrations = await prisma.parentRegistration.findMany({
      where: { parent_id: parentId },
      include: {
        students: {
          include: { student: { include: { grade_level: true } } },
        },
        files: { include: { file: true } },
        verifier: { select: { user_id: true, fname: true, lname: true } },
      },
      orderBy: { submitted_at: "desc" },
    });

    // Files only remain on PENDING/NEEDS_REVISION rows; refreshing an empty list is free.
    return Promise.all(
      registrations.map((reg) => parentsService.refreshRegistrationFileUrls(reg)),
    );
  },

  async getChildLibraryRecords({ parent_id, student_id, page = 1, limit = 10 }) {
    await parentsService.assertChildAccess(parent_id, student_id);

    const skip = (parseInt(page) - 1) * clampLimit(limit);
    const take = clampLimit(limit);

    const [records, total] = await Promise.all([
      prisma.materialBorrowRecord.findMany({
        where: { student_id },
        skip,
        take,
        include: {
          copy: {
            include: {
              item: true,
            },
          },
        },
        orderBy: { borrowed_at: "desc" },
      }),
      prisma.materialBorrowRecord.count({ where: { student_id } }),
    ]);

    return {
      records: records.map((record) => ({ ...record, ...loanFields(record) })),
      pagination: {
        total,
        page: parseInt(page),
        limit: clampLimit(limit),
        totalPages: Math.ceil(total / clampLimit(limit)),
      },
    };
  },
};

const { wrapService } = require("../utils/cache");

// Reads are cached (args incl. user/roles are in the key); every other method clears the cache.
module.exports = wrapService(parentsService, {
  ns: "parents",
  reads: {"getAllRegistrations":30000,"getRegistrationById":30000,"getMyChildren":30000,"getChildGrades":30000,"getChildAttendance":30000,"getChildSchedule":30000,"getMyRegistrations":30000,"getChildLibraryRecords":30000},
  pure: ["getAccessibleLrns","assertChildAccess","findReviewableRegistration","refreshRegistrationFileUrls"],
});
