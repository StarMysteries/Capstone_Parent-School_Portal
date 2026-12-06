const curriculumsService = require("../services/curriculums.service");

const NOT_FOUND = new Set([
  "Curriculum not found",
  "Grade level not found",
  "Subject not found",
  "Subject assignment not found",
]);

const handle = (action, status = 200, message) => async (req, res, next) => {
  try {
    const data = await action(req);
    res.status(status).json({ ...(message && { message }), data });
  } catch (error) {
    if (error.status) return res.status(error.status).json({ message: error.message });
    if (NOT_FOUND.has(error.message)) return res.status(404).json({ message: error.message });
    if (error.code === "P2002") {
      return res.status(409).json({ message: "Subject is already assigned to this grade level" });
    }
    next(error);
  }
};

const id = (req) => parseInt(req.params.id, 10);

module.exports = {
  list: handle(() => curriculumsService.list()),
  create: handle((req) => curriculumsService.create(req.body), 201, "Curriculum created successfully"),
  update: handle((req) => curriculumsService.update(id(req), req.body), 200, "Curriculum updated successfully"),
  remove: handle(async (req) => curriculumsService.remove(id(req)), 200, "Curriculum deleted successfully"),
  assignSubject: handle(
    (req) =>
      curriculumsService.assignSubject(
        id(req),
        parseInt(req.params.gradeLevelId, 10),
        parseInt(req.body.subject_id, 10),
      ),
    201,
    "Subject assigned successfully",
  ),
  removeSubject: handle(
    async (req) =>
      curriculumsService.removeSubject(
        id(req),
        parseInt(req.params.gradeLevelId, 10),
        parseInt(req.params.subjectId, 10),
      ),
    200,
    "Subject removed successfully",
  ),
};
