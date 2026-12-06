const express = require("express");
const { body } = require("express-validator");
const controller = require("../controllers/curriculums.controller");
const validate = require("../middlewares/validation");
const { authenticate, authorize } = require("../middlewares/auth");
const { idParam, nameField, INT_MAX } = require("../utils/curriculumRules");

const router = express.Router();

router.use(authenticate);
router.use(authorize("Principal"));

router.get("/", controller.list);

router.post(
  "/",
  [
    nameField(),
    body("curr_startyear").isInt({ min: 2000, max: 2100 }).withMessage("Starting year is required"),
  ],
  validate,
  controller.create,
);

router.put(
  "/:id",
  [idParam("id"), nameField().optional()],
  validate,
  controller.update,
);

router.delete("/:id", idParam("id"), validate, controller.remove);

router.post(
  "/:id/grade-levels/:gradeLevelId",
  [
    idParam("id"),
    idParam("gradeLevelId"),
    body("subject_id").isInt({ min: 1, max: INT_MAX }).withMessage("Subject is required"),
  ],
  validate,
  controller.assignSubject,
);

router.delete(
  "/:id/grade-levels/:gradeLevelId/subjects/:subjectId",
  [idParam("id"), idParam("gradeLevelId"), idParam("subjectId")],
  validate,
  controller.removeSubject,
);

module.exports = router;
