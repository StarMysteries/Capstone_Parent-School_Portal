const express = require("express");
const { body, param } = require("express-validator");
const controller = require("../controllers/curriculums.controller");
const validate = require("../middlewares/validation");
const { authenticate, authorize } = require("../middlewares/auth");

const router = express.Router();

router.use(authenticate);
router.use(authorize("Principal"));

const idParam = param("id").isInt();

router.get("/", controller.list);

router.post(
  "/",
  [
    body("curr_name").trim().notEmpty().withMessage("Curriculum name is required"),
    body("curr_startyear").isInt({ min: 2000, max: 2100 }).withMessage("Starting year is required"),
  ],
  validate,
  controller.create,
);

router.put("/:id", idParam, validate, controller.update);

router.delete("/:id", idParam, validate, controller.remove);

router.post(
  "/:id/grade-levels/:gradeLevelId",
  [idParam, param("gradeLevelId").isInt(), body("subject_id").isInt().withMessage("Subject is required")],
  validate,
  controller.assignSubject,
);

router.delete(
  "/:id/grade-levels/:gradeLevelId/subjects/:subjectId",
  [idParam, param("gradeLevelId").isInt(), param("subjectId").isInt()],
  validate,
  controller.removeSubject,
);

module.exports = router;
