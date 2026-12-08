const prisma = require("../config/database");
const { clampLimit } = require("../utils/pagination");
const { toTitleCaseName, toUpperCaseName } = require("../utils/titleCase");
const { uploadFiles, applyFileReplacement, deleteFileQuietly } = require("../utils/supabaseStorage");
const { findOrThrow } = require("../utils/findOrThrow");
const { hashPassword, comparePassword } = require("../utils/hashUtil");
const MIN_PASSWORD_LENGTH = 8;

const usersService = {
  /**
   * Upload multer file objects to Supabase Storage in parallel and persist
   * File records.
   *
   * uploadFiles() uploads all files concurrently and returns an array of
   * permanent signed URLs in the same order as the input. Each URL is stored
   * directly in File.file_path — no URL generation step is needed on reads.
   *
   * Precondition: the User row for `uploaded_by` must already exist in the DB
   * because File.uploaded_by is a non-nullable FK referencing User.user_id.
   *
   * @param {Array<{originalname,path,mimetype,size}>} files  multer file objects
   * @param {number} uploaded_by  user_id of the owning user
   * @returns {Promise<Array>} created File records (file_path = signed URL)
   */
  async createFiles(files, uploaded_by, options = {}) {
    if (!files || files.length === 0) return [];

    // Uploader check and storage upload are independent: run them together and
    // delete the uploaded objects if the uploader turns out not to exist.
    const [uploader, uploaded] = await Promise.allSettled([
      prisma.user.findUnique({
        where: { user_id: uploaded_by },
        select: { user_id: true },
      }),
      uploadFiles(files, options.storageTarget || "parent_docs"),
    ]);
    if (uploaded.status === "rejected") throw uploaded.reason;
    const signedUrls = uploaded.value;

    try {
      if (uploader.status === "rejected") throw uploader.reason;
      if (!uploader.value) throw new Error("Uploader not found");

      // One round-trip: insert and return the created rows in input order.
      return await prisma.file.createManyAndReturn({
        data: files.map((f, i) => ({
          file_name: f.originalname,
          file_path: signedUrls[i],
          file_type: f.mimetype,
          file_size: f.size,
          uploaded_by,
        })),
      });
    } catch (error) {
      await Promise.all(
        signedUrls.map((url) => deleteFileQuietly(url, "users.service.createFiles")),
      );
      throw error;
    }
  },

  async getAllUsers({ page, limit, role, status }) {
    const skip = (parseInt(page) - 1) * clampLimit(limit);
    const take = clampLimit(limit);

    const where = {};
    if (status) {
      where.account_status = status;
    }
    if (role) {
      where.roles = {
        some: {
          role: role,
        },
      };
    }

    const [users, total] = await Promise.all([
      prisma.user.findMany({
        where,
        skip,
        take,
        select: {
          user_id: true,
          email: true,
          fname: true,
          lname: true,
          contact_num: true,
          address: true,
          account_status: true,
          created_at: true,
          date_of_birth: true,
          roles: true,
        },
        orderBy:
          role === "Parent"
            ? [{ created_at: "desc" }, { user_id: "desc" }]
            : [{ lname: "asc" }, { fname: "asc" }],
      }),
      prisma.user.count({ where }),
    ]);

    return {
      users,
      pagination: {
        total,
        page: parseInt(page),
        limit: clampLimit(limit),
        totalPages: Math.ceil(total / clampLimit(limit)),
      },
    };
  },

  async getUserById(userId) {
    const user = await prisma.user.findUnique({
      where: { user_id: userId },
      select: {
        user_id: true,
        email: true,
        fname: true,
        lname: true,
        contact_num: true,
        address: true,
        account_status: true,
        created_at: true,
        updated_at: true,
        roles: true,
      },
    });

    if (!user) {
      throw new Error("User not found");
    }

    return user;
  },

  async updateUser(userId, updateData) {
    const existingUser = await prisma.user.findUnique({
      where: { user_id: userId },
      include: { roles: true },
    });
    if (!existingUser) {
      throw new Error("User not found");
    }

    if (updateData.email && updateData.email !== existingUser.email) {
      const duplicateEmail = await prisma.user.findUnique({
        where: { email: updateData.email },
      });
      if (duplicateEmail) {
        throw new Error("Email is already in use");
      }
    }

    // Faculty names are UPPERCASE; parent names stay Title Case.
    const isFaculty = existingUser.roles.some((r) => r.role !== "Parent");
    const formatName = isFaculty ? toUpperCaseName : toTitleCaseName;
    for (const field of ["fname", "lname"]) {
      if (updateData[field] !== undefined) updateData[field] = formatName(updateData[field]);
    }

    const user = await prisma.user.update({
      where: { user_id: userId },
      data: updateData,
      select: {
        user_id: true,
        email: true,
        fname: true,
        lname: true,
        contact_num: true,
        address: true,
        account_status: true,
        updated_at: true,
      },
    });

    return user;
  },

  async replaceUserPhoto(userId, file) {
    const existingUser = await prisma.user.findUnique({
      where: { user_id: userId },
      select: { user_id: true, photo_path: true },
    });
    if (!existingUser) {
      throw new Error("User not found");
    }

    const updatedUser = await applyFileReplacement({
      file,
      previousFileUrl: existingUser.photo_path,
      targetKey: "profile_photo",
      logContext: "users.service",
      persist: (newPhotoPath) =>
        prisma.user.update({
          where: { user_id: userId },
          data: { photo_path: newPhotoPath },
          select: {
            user_id: true,
            email: true,
            fname: true,
            lname: true,
            contact_num: true,
            address: true,
            account_status: true,
            updated_at: true,
          },
        }),
    });

    return updatedUser;
  },

  /**
   * Update a user's account_status and/or roles in a single operation.
   *
   * Either field is optional — supply one or both. When roles is provided,
   * all existing role records are replaced atomically inside a transaction
   * so the user is never left in a roleless state if something fails.
   *
   * @param {number} userId
   * @param {{ account_status?: string, roles?: string[] }} payload
   * @returns {{ user_id, email, fname, lname, account_status, roles }}
   */
  async updateAccountSettings(userId, { account_status, roles }) {
    const existingUser = await prisma.user.findUnique({
      where: { user_id: userId },
      include: { roles: true },
    });
    if (!existingUser) {
      throw new Error("User not found");
    }

    // Same status is only an error for a status-only request; a role change on
    // an already-active/inactive account must go through.
    const statusUnchanged =
      account_status && existingUser.account_status === account_status;
    if (statusUnchanged && !roles) {
      throw new Error(`User account is already ${account_status}`);
    }

    return prisma.$transaction(async (tx) => {
      // Update account_status when provided
      if (account_status && !statusUnchanged) {
        await tx.user.update({
          where: { user_id: userId },
          data: { account_status },
        });
        if (account_status === "Inactive") {
          await tx.userTrustedDevice.deleteMany({ where: { user_id: userId } });
        }
      }

      // Replace roles when provided
      if (roles) {
        const uniqueRoles = [...new Set(roles)];
        await tx.userRole_Model.deleteMany({ where: { user_id: userId } });
        await tx.userRole_Model.createMany({
          data: uniqueRoles.map((role) => ({ user_id: userId, role })),
        });
      }

      // Return the full updated user
      return tx.user.findUnique({
        where: { user_id: userId },
        select: {
          user_id: true,
          email: true,
          fname: true,
          lname: true,
          account_status: true,
          roles: true,
        },
      });
    });
  },

  async assignRole(userId, role) {
    const existingUser = await prisma.user.findUnique({
      where: { user_id: userId },
    });
    if (!existingUser) {
      throw new Error("User not found");
    }

    const existingRole = await prisma.userRole_Model.findFirst({
      where: { user_id: userId, role },
    });
    if (existingRole) {
      throw new Error("User already has this role");
    }

    const userRole = await prisma.userRole_Model.create({
      data: { user_id: userId, role },
    });

    return userRole;
  },

  async removeRole(userId, roleId) {
    const existingRole = await prisma.userRole_Model.findFirst({
      where: { ur_id: roleId, user_id: userId },
    });
    if (!existingRole) {
      throw new Error("Role not found for this user");
    }

    await prisma.userRole_Model.delete({
      where: { ur_id: roleId, user_id: userId },
    });

    return true;
  },

  /**
   * Change a user's password after verifying the current one.
   * @param {number} userId
   * @param {string} currentPassword  Plain-text current password
   * @param {string} newPassword      Plain-text new password
   */
  async changePassword(userId, currentPassword, newPassword) {
    if (!newPassword || newPassword.length < MIN_PASSWORD_LENGTH) {
      throw new Error(
        `New password must be at least ${MIN_PASSWORD_LENGTH} characters`,
      );
    }

    const user = await prisma.user.findUnique({
      where: { user_id: userId },
      select: { user_id: true, password: true },
    });

    if (!user) {
      throw new Error("User not found");
    }

    const isMatch = await comparePassword(currentPassword, user.password);
    if (!isMatch) {
      throw new Error("Current password is incorrect");
    }

    const hashed = await hashPassword(newPassword);
    await prisma.$transaction([
      prisma.user.update({
        where: { user_id: userId },
        data: { password: hashed },
      }),
      prisma.userTrustedDevice.deleteMany({ where: { user_id: userId } }),
    ]);

    return true;
  },
};

const { wrapService } = require("../utils/cache");

// Reads are cached (args incl. user/roles are in the key); every other method clears the cache.
module.exports = wrapService(usersService, {
  ns: "users",
  reads: {"getAllUsers":30000,"getUserById":30000},
  pure: [],
});
