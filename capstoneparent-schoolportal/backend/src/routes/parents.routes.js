const express = require("express");
const { body, param, query } = require("express-validator");
const parentsController = require("../controllers/parents.controller");
const prisma = require("../config/database");
const validate = require("../middlewares/validation");
const { authenticate, authorize } = require("../middlewares/auth");

const path = require("path");
const multer = require("multer");
const ALLOWED_UPLOAD_MIME_TYPES = ["image/jpeg", "image/png", "image/jpg", "application/pdf"];
const ALLOWED_UPLOAD_EXTENSIONS = [".jpg", ".jpeg", ".png", ".pdf"];

const upload = multer({
  dest: "uploads/",
  limits: { fileSize: 5 * 1024 * 1024, files: 10 },
  fileFilter: (req, file, cb) => {
    const ext = path.extname(file.originalname || "").toLowerCase();
    if (
      ALLOWED_UPLOAD_MIME_TYPES.includes(file.mimetype) &&
      ALLOWED_UPLOAD_EXTENSIONS.includes(ext)
    ) {
      return cb(null, true);
    }
    const err = new Error("Only JPG, PNG, and PDF files are allowed");
    err.status = 400;
    cb(err);
  },
});

const router = express.Router();

// All routes require authentication
router.use(authenticate);

// Parent-facing routes should only be accessible after their registration has
// been verified by staff. Admin/teacher review routes remain available below.
const requireVerifiedParentRegistration = async (req, res, next) => {
  try {
    const userRoles = (req.user.roles || []).map((r) => r.role);

    if (!userRoles.includes("Parent")) {
      return next();
    }

    if (req.user.account_status !== "Active") {
      return res.status(403).json({
        message: "Parent account is pending verification",
      });
    }

    const verifiedRegistration = await prisma.parentRegistration.findFirst({
      where: {
        parent_id: req.user.user_id,
        status: "VERIFIED",
      },
    });

    if (!verifiedRegistration) {
      return res.status(403).json({
        message: "Parent registration is pending verification",
      });
    }

    return next();
  } catch (error) {
    return next(error);
  }
};

// Submit parent registration (accept file uploads)
router.post(
  "/register",
  upload.array("attachments", 10),
  [
    body("student_ids")
      .customSanitizer((val) => {
        if (typeof val === "string") {
          try {
            return JSON.parse(val);
          } catch (e) {
            return val;
          }
        }
        return val;
      })
      .isArray({ min: 1 }),
    body("student_ids.*").isInt(),
    // files are handled via multipart form-data (req.files)
  ],
  validate,
  parentsController.submitRegistration,
);

// Resubmit a registration that needs revision (updates existing record)
router.patch(
  "/registrations/:id/resubmit",
  upload.array("attachments", 10),
  [
    param("id").isInt(),
    body("fname").optional({ values: "falsy" }).trim().matches(/^[\p{L}][\p{L}\s.'-]*$/u).withMessage("First name must contain letters only"),
    body("lname").optional({ values: "falsy" }).trim().matches(/^[\p{L}][\p{L}\s.'-]*$/u).withMessage("Last name must contain letters only"),
    body("contact_num").optional({ values: "falsy" }).isNumeric().withMessage("Contact number must be numeric"),
    body("address").optional({ values: "falsy" }).trim(),
  ],
  validate,
  parentsController.resubmitRegistration,
);

// Get the logged-in parent's own registrations (accessible to the authenticated parent)
router.get("/my-registrations", parentsController.getMyRegistrations);

// Get all parent registrations (Admin, Teacher only)
router.get(
  "/registrations",
  authorize("Admin", "Teacher", "Principal"),
  [
    query("status").optional().isIn(["VERIFIED", "PENDING", "DENIED", "NEEDS_REVISION"]),
    query("page").optional().isInt({ min: 1 }),
    query("limit").optional().isInt({ min: 1, max: 100 }),
  ],
  validate,
  parentsController.getAllRegistrations,
);

// Get parent registration by ID (owner, or reviewer in scope)
router.get(
  "/registrations/:id",
  param("id").isInt(),
  validate,
  parentsController.getRegistrationById,
);

// Verify parent registration (Admin, Teacher only)
router.patch(
  "/registrations/:id/verify",
  authorize("Admin", "Teacher", "Principal"),
  [
    param("id").isInt(),
    body("status").isIn(["VERIFIED", "NEEDS_REVISION", "DENIED"]),
    body("remarks").optional().isString(),
    body("missing_documents").optional().isArray(),
  ],
  validate,
  parentsController.verifyRegistration,
);

// Revoke a verified registration (Admin, Teacher, Principal)
router.patch(
  "/registrations/:id/revoke",
  authorize("Admin", "Teacher", "Principal"),
  [param("id").isInt(), body("remarks").isString().notEmpty()],
  validate,
  parentsController.revokeRegistration,
);

// Get my children (for parents)
router.get("/my-children", requireVerifiedParentRegistration, parentsController.getMyChildren);

// Get child grades
router.get(
  "/children/:studentId/grades",
  requireVerifiedParentRegistration,
  param("studentId").isInt(),
  validate,
  parentsController.getChildGrades,
);

// Get child attendance
router.get(
  "/children/:studentId/attendance",
  requireVerifiedParentRegistration,
  param("studentId").isInt(),
  validate,
  parentsController.getChildAttendance,
);

// Get child schedule
router.get(
  "/children/:studentId/schedule",
  requireVerifiedParentRegistration,
  param("studentId").isInt(),
  validate,
  parentsController.getChildSchedule,
);

// Get child library records
router.get(
  "/children/:studentId/library",
  requireVerifiedParentRegistration,
  [
    param("studentId").isInt(),
    query("page").optional().isInt({ min: 1 }),
    query("limit").optional().isInt({ min: 1, max: 100 }),
  ],
  validate,
  parentsController.getChildLibraryRecords,
);

module.exports = router;
