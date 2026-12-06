const express = require("express");
const { body, param } = require("express-validator");
const predefinedSubjectsController = require("../controllers/predefined-subjects.controller");
const validate = require("../middlewares/validation");
const { authenticate, authorize } = require("../middlewares/auth");

const router = express.Router();

router.use(authenticate);
router.use(authorize("Principal"));

router.get("/", predefinedSubjectsController.getAllSubjects);

router.get("/archived", predefinedSubjectsController.getArchivedSubjects);

router.post(
  "/subjects",
  body("name").notEmpty().withMessage("Subject name is required"),
  validate,
  predefinedSubjectsController.createSubject,
);

router.delete(
  "/subjects/:subjectId",
  param("subjectId").isInt(),
  validate,
  predefinedSubjectsController.archiveSubject,
);

router.put(
  "/subjects/:subjectId/unarchive",
  param("subjectId").isInt(),
  validate,
  predefinedSubjectsController.unarchiveSubject,
);

module.exports = router;
