const prisma = require("../config/database");
const { findOrThrow } = require("../utils/findOrThrow");
const { deleteFileQuietly, deleteOrphanedFiles, refreshSignedUrl } = require("../utils/supabaseStorage");
const {
  sendParentVerifiedEmail,
  sendParentDeniedEmail,
  sendParentRevokedEmail,
} = require("../utils/emailUtil");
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
  async purgeExpiredPendingRegistrations() {
    const cutoff = new Date(Date.now() - PENDING_REGISTRATION_TTL_MS);
    const expiredRegistrations = await prisma.parentRegistration.findMany({
      where: {
        status: "PENDING",
        submitted_at: { lte: cutoff },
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
          file_path: await refreshSignedUrl(entry.file.file_path),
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
    await parentsService.purgeExpiredPendingRegistrations();

    const parsedStudentIds = (student_ids || []).map((id) => parseInt(id, 10));
    const parsedFileIds = (file_ids || []).map((id) => parseInt(id, 10));

    await findOrThrow(
      () => prisma.user.findUnique({ where: { user_id: parent_id } }),
      "Parent not found",
    );

    const duplicateStudentRegistration = await prisma.parentRegistration.findFirst({
      where: { 
        parent_id, 
        status: { in: ["PENDING", "VERIFIED"] },
        students: {
          some: {
            student_id: { in: parsedStudentIds }
          }
        }
      },
    });

    if (duplicateStudentRegistration) {
      throw new Error("One or more students already have an active or pending registration under your account");
    }

    const students = await prisma.student.findMany({
      where: { student_id: { in: parsedStudentIds } },
    });
    if (students.length !== parsedStudentIds.length) {
      throw new Error("One or more students not found");
    }

    if (parsedFileIds.length > 0) {
      const files = await prisma.file.findMany({
        where: { file_id: { in: parsedFileIds } },
      });
      if (files.length !== parsedFileIds.length) {
        throw new Error("One or more files not found");
      }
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

  async getAllRegistrations({ page, limit, status }) {
    await parentsService.purgeExpiredPendingRegistrations();

    const skip = (parseInt(page) - 1) * parseInt(limit);
    const take = parseInt(limit);

    const where = {};
    if (status) where.status = status;

    const [registrations, total] = await Promise.all([
      prisma.parentRegistration.findMany({
        where,
        skip,
        take,
        include: {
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
        },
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
        limit: parseInt(limit),
        totalPages: Math.ceil(total / parseInt(limit)),
      },
    };
  },

  async getRegistrationById(registrationId) {
    await parentsService.purgeExpiredPendingRegistrations();

    const registration = await prisma.parentRegistration.findUnique({
      where: { pr_id: registrationId },
      include: {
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
      },
    });

    if (!registration) throw new Error("Registration not found");
    return parentsService.refreshRegistrationFileUrls(registration);
  },

  async resubmitRegistration({ pr_id, parent_id, file_ids, profile = {} }) {
    await parentsService.purgeExpiredPendingRegistrations();

    const registration = await prisma.parentRegistration.findUnique({
      where: { pr_id },
      include: {
        files: true,
      },
    });

    if (!registration) throw new Error("Registration not found");
    if (registration.parent_id !== parent_id) {
      throw new Error("Access denied: You do not own this registration");
    }
    if (registration.status !== "DENIED") {
      throw new Error("Only denied registrations can be resubmitted");
    }

    // Only the profile fields the parent is allowed to correct on resubmission.
    const profileData = {};
    for (const field of ["fname", "lname", "contact_num", "address"]) {
      if (typeof profile[field] === "string" && profile[field].trim()) {
        profileData[field] = profile[field].trim();
      }
    }

    // Update registration status and remove links to old files (records were already deleted upon denial)
    return prisma.$transaction(async (tx) => {
      if (Object.keys(profileData).length > 0) {
        await tx.user.update({ where: { user_id: parent_id }, data: profileData });
      }

      return tx.parentRegistration.update({
        where: { pr_id },
        data: {
          status: "PENDING",
          remarks: null,
          submitted_at: new Date(),
          files: {
            deleteMany: {}, // Remove any remaining links
            create: (file_ids || []).map((fileId) => ({
              file_id: fileId,
            })),
          },
        },
        include: {
          students: { include: { student: true } },
          files: { include: { file: true } },
        },
      });
    });
  },

  // Turn a VERIFIED registration back into DENIED. Parent access checks require
  // status VERIFIED, so access to the students' records stops immediately.
  async revokeRegistration({ pr_id, remarks, revoked_by }) {
    const existing = await prisma.parentRegistration.findUnique({
      where: { pr_id },
      select: { status: true },
    });
    if (!existing) throw new Error("Registration not found");
    if (existing.status !== "VERIFIED") {
      throw new Error("Only verified registrations can be revoked");
    }

    const claimed = await prisma.parentRegistration.updateMany({
      where: { pr_id, status: "VERIFIED" },
      data: {
        status: "DENIED",
        remarks,
        verified_by: revoked_by,
        verified_at: new Date(),
      },
    });
    if (claimed.count === 0) {
      throw new Error("Only verified registrations can be revoked");
    }

    const registration = await prisma.parentRegistration.findUnique({
      where: { pr_id },
      include: {
        parent: {
          select: { user_id: true, fname: true, lname: true, email: true },
        },
        students: { include: { student: true } },
      },
    });

    // Email is best-effort: the status change has already committed.
    try {
      if (registration.parent?.email) {
        const parentName =
          `${registration.parent.fname || ""} ${registration.parent.lname || ""}`.trim();
        await sendParentRevokedEmail(registration.parent.email, parentName, remarks);
      }
    } catch (error) {
      console.error(
        `[revokeRegistration] Failed sending revoke email for PR_ID ${pr_id}: ${error.message}`,
      );
    }

    return registration;
  },

  async verifyRegistration({ pr_id, status, remarks, verified_by }) {
    await parentsService.purgeExpiredPendingRegistrations();

    const existingRegistration = await prisma.parentRegistration.findUnique({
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
        files: {
          include: {
            file: true,
          },
        },
      },
    });
    if (!existingRegistration) throw new Error("Registration not found");
    if (existingRegistration.status !== "PENDING") {
      throw new Error("Registration has already been processed");
    }

    await findOrThrow(
      () => prisma.user.findUnique({ where: { user_id: verified_by } }),
      "Verifier not found",
    );

    // Claim the PENDING -> final transition atomically so concurrent reviews
    // cannot both succeed.
    const claimed = await prisma.parentRegistration.updateMany({
      where: { pr_id, status: "PENDING" },
      data: { status, remarks, verified_by, verified_at: new Date() },
    });
    if (claimed.count === 0) {
      throw new Error("Registration has already been processed");
    }

    const registration = await prisma.parentRegistration.findUnique({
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

    if (status === "VERIFIED" && registration.parent) {
      await prisma.user.update({
        where: { user_id: registration.parent.user_id },
        data: { account_status: "Active" },
      });
    }

    if (status === "VERIFIED" || status === "DENIED") {
      try {
        await parentsService.deleteRegistrationFiles(existingRegistration.files || []);
      } catch (error) {
        console.error(
          `[verifyRegistration] Failed cleaning up files for PR_ID ${pr_id}: ${error.message}`,
        );
      }
    }

    // Email is best-effort: the status change has already committed.
    try {
      if (status === "VERIFIED" && registration.parent?.email) {
        const parentName =
          `${registration.parent.fname || ""} ${registration.parent.lname || ""}`.trim();
        const studentNames = registration.students.map(
          (s) => `${s.student.fname} ${s.student.lname}`,
        );
        await sendParentVerifiedEmail(
          registration.parent.email,
          parentName,
          studentNames,
        );
      }

      if (status === "DENIED" && registration.parent?.email) {
        const parentName =
          `${registration.parent.fname || ""} ${registration.parent.lname || ""}`.trim();
        await sendParentDeniedEmail(registration.parent.email, parentName, remarks);
      }
    } catch (error) {
      console.error(
        `[verifyRegistration] Failed sending ${status} email for PR_ID ${pr_id}: ${error.message}`,
      );
    }

    return registration;
  },

  async getMyChildren(parentId) {
    await parentsService.purgeExpiredPendingRegistrations();

    await findOrThrow(
      () => prisma.user.findUnique({ where: { user_id: parentId } }),
      "Parent not found",
    );

    const verifiedRegistrations = await prisma.parentRegistration.findMany({
      where: { parent_id: parentId, status: "VERIFIED" },
      include: {
        students: {
          include: {
            student: {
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
            },
          },
        },
      },
    });

    return verifiedRegistrations.flatMap((reg) =>
      reg.students.map((s) => {
        const student = s.student;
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
      }),
    );
  },

  async getChildGrades({ parent_id, student_id }) {
    await parentsService.purgeExpiredPendingRegistrations();

    const hasAccess = await prisma.parentRegistration.findFirst({
      where: {
        parent_id,
        status: "VERIFIED",
        students: { some: { student_id } },
      },
    });
    if (!hasAccess) throw new Error("Access denied to this student record");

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
    await parentsService.purgeExpiredPendingRegistrations();

    const hasAccess = await prisma.parentRegistration.findFirst({
      where: {
        parent_id,
        status: "VERIFIED",
        students: { some: { student_id } },
      },
    });
    if (!hasAccess) throw new Error("Access denied to this student record");

    return prisma.attendanceRecord.findMany({
      where: { student_id },
      orderBy: { month: "asc" },
    });
  },

  async getChildSchedule({ parent_id, student_id }) {
    await parentsService.purgeExpiredPendingRegistrations();

    const hasAccess = await prisma.parentRegistration.findFirst({
      where: {
        parent_id,
        status: "VERIFIED",
        students: { some: { student_id } },
      },
    });
    if (!hasAccess) throw new Error("Access denied to this student record");

    // Find the class list the student is currently in
    const studentEnrollment = await prisma.classListStudent.findFirst({
      where: { student_id },
      include: {
        class_list: {
          include: {
            subject_records: {
              include: {
                subject_record: {
                  include: {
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

    // Refresh the signed URL for the class schedule if it exists
    if (studentEnrollment?.class_list?.class_sched) {
      studentEnrollment.class_list.class_sched = await refreshSignedUrl(
        studentEnrollment.class_list.class_sched,
      );
    }

    return studentEnrollment?.class_list || null;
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

    // Refresh signed file URLs only for PENDING registrations (files are deleted after verification/denial)
    return Promise.all(
      registrations.map((reg) =>
        reg.status === "PENDING"
          ? parentsService.refreshRegistrationFileUrls(reg)
          : reg,
      ),
    );
  },

  async getChildLibraryRecords({ parent_id, student_id, page = 1, limit = 10 }) {
    await parentsService.purgeExpiredPendingRegistrations();

    const hasAccess = await prisma.parentRegistration.findFirst({
      where: {
        parent_id,
        status: "VERIFIED",
        students: { some: { student_id } },
      },
    });
    if (!hasAccess) throw new Error("Access denied to this student record");

    const skip = (parseInt(page) - 1) * parseInt(limit);
    const take = parseInt(limit);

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
      records,
      pagination: {
        total,
        page: parseInt(page),
        limit: parseInt(limit),
        totalPages: Math.ceil(total / parseInt(limit)),
      },
    };
  },
};

module.exports = parentsService;
