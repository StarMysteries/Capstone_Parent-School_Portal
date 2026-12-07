const express = require("express");
const { body, param } = require("express-validator");
const usersController = require("../controllers/users.controller");
const validate = require("../middlewares/validation");
const { authenticate, authorize, requireSelfOrAdmin } = require("../middlewares/auth");

const multer = require("multer");
const { imageFileFilter } = require("../utils/uploadFilters");
const upload = multer({
  dest: "uploads/",
  limits: { fileSize: 5 * 1024 * 1024, files: 1 },
  fileFilter: imageFileFilter,
});

const prisma = require("../config/database");

const router = express.Router();

const PRIVILEGED_ROLES = ["Admin", "Principal"];

/**
 * Only an Admin may grant, remove or replace Admin/Principal roles, or change
 * the roles of a user who already holds one. Principals may manage the rest.
 */
const restrictPrivilegedRoleChanges = async (req, res, next) => {
  try {
    const callerRoles = (req.user?.roles || []).map((r) => r.role);
    if (callerRoles.includes("Admin")) return next();

    const deny = () =>
      res
        .status(403)
        .json({ message: "Only an Admin can assign or modify Admin and Principal roles" });

    const requested = [].concat(req.body?.roles || [], req.body?.role || []);
    if (requested.some((r) => PRIVILEGED_ROLES.includes(r))) return deny();

    const touchesRoles =
      req.body?.roles !== undefined || req.body?.role !== undefined || req.params.roleId;
    if (touchesRoles) {
      const targetId = parseInt(req.params.id);
      const existing = await prisma.userRole_Model.findMany({
        where: { user_id: targetId },
      });
      if (existing.some((r) => PRIVILEGED_ROLES.includes(r.role))) return deny();
    }
    next();
  } catch (error) {
    next(error);
  }
};

// All routes require authentication
router.use(authenticate);

// Get all users (Admin, Principal only)
router.get("/", authorize("Admin", "Principal"), usersController.getAllUsers);

// Get user by ID
router.get(
  "/:id",
  requireSelfOrAdmin,
  param("id").isInt(),
  validate,
  usersController.getUserById,
);

// Update user profile fields (fname, lname, contact_num, address, email, date_of_birth)
router.put(
  "/:id",
  requireSelfOrAdmin,
  [
    param("id").isInt(),
    body("fname").optional().trim(),
    body("lname").optional().trim(),
    body("contact_num").optional(),
    body("address").optional(),
    body("email").optional().isEmail().withMessage("Invalid email format"),
    body("date_of_birth").optional().isISO8601().withMessage("Invalid date format"),
  ],
  validate,
  usersController.updateUser,
);

// Upload user profile picture
router.post(
  "/:id/photo",
  requireSelfOrAdmin,
  upload.single("photo"),
  [param("id").isInt()],
  validate,
  usersController.uploadPhoto,
);

// Update account_status and/or roles in one request (Admin, Principal only)
// Body: { "account_status": "Active", "roles": ["Teacher", "Parent"] }
// Both fields are optional — supply one or both.
router.patch(
  "/:id/account",
  authorize("Admin"),
  [
    param("id").isInt(),
    body("account_status")
      .optional()
      .isIn(["Active", "Inactive"])
      .withMessage("Account status must be Active or Inactive"),
    body("roles")
      .optional()
      .isArray({ min: 1 })
      .withMessage("Roles must be a non-empty array"),
    body("roles.*")
      .optional()
      .isIn([
        "Parent",
        "Librarian",
        "Teacher",
        "Admin",
        "Principal",
      ])
      .withMessage(
        "Each role must be one of: Parent, Librarian, Teacher, Admin, Principal",
      ),
  ],
  validate,
  restrictPrivilegedRoleChanges,
  usersController.updateAccountSettings,
);

// Assign a single role (Admin, Principal only)
router.post(
  "/:id/roles",
  authorize("Admin", "Principal"),
  [
    param("id").isInt(),
    body("role").isIn([
      "Parent",
      "Librarian",
      "Teacher",
      "Admin",
      "Principal",
    ]),
  ],
  validate,
  restrictPrivilegedRoleChanges,
  usersController.assignRole,
);

// Remove a single role (Admin, Principal only)
router.delete(
  "/:id/roles/:roleId",
  authorize("Admin", "Principal"),
  [param("id").isInt(), param("roleId").isInt()],
  validate,
  restrictPrivilegedRoleChanges,
  usersController.removeRole,
);

// Change own password (authenticated user)
router.patch(
  "/:id/password",
  requireSelfOrAdmin,
  [
    param("id").isInt(),
    body("currentPassword")
      .notEmpty()
      .withMessage("currentPassword is required"),
    body("newPassword")
      .isLength({ min: 8, max: 72 })
      .withMessage("newPassword must be between 8 and 72 characters"),
  ],
  validate,
  usersController.changePassword,
);

module.exports = router;

