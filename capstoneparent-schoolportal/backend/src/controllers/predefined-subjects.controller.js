const predefinedSubjectsService = require("../services/predefined-subjects.service");

const isMissingGradeLevelSubjectsTable = (error) =>
  error?.code === "P2021" &&
  error?.meta?.table === "public.grade_level_subjects";

const predefinedSubjectsController = {
  async getAllSubjects(_req, res, next) {
    try {
      const subjects = await predefinedSubjectsService.getAllSubjects();
      res.status(200).json({ data: subjects });
    } catch (error) {
      if (isMissingGradeLevelSubjectsTable(error)) {
        return res.status(503).json({
          message:
            "Database migration required: apply migration 20260415120000_add_grade_level_subjects before using predefined subjects.",
        });
      }
      next(error);
    }
  },

  async createSubject(req, res, next) {
    try {
      const subject = await predefinedSubjectsService.createSubject(req.body.name);
      res.status(201).json({
        message: "Subject created successfully",
        data: subject,
      });
    } catch (error) {
      if (error.message === "Subject name is required") {
        return res.status(400).json({ message: error.message });
      }
      if (error.message === "Subject name already exists" || error.code === "P2002") {
        return res.status(409).json({ message: "Subject name already exists" });
      }
      if (isMissingGradeLevelSubjectsTable(error)) {
        return res.status(503).json({
          message:
            "Database migration required: apply migration 20260415120000_add_grade_level_subjects before using predefined subjects.",
        });
      }
      next(error);
    }
  },

  async archiveSubject(req, res, next) {
    try {
      await predefinedSubjectsService.archiveSubject(parseInt(req.params.subjectId, 10));
      res.status(200).json({ message: "Subject archived successfully" });
    } catch (error) {
      if (error.message === "Subject not found") {
        return res.status(404).json({ message: error.message });
      }
      if (error.message === "Subject is assigned to a curriculum and cannot be archived") {
        return res.status(409).json({ message: error.message });
      }
      if (isMissingGradeLevelSubjectsTable(error)) {
        return res.status(503).json({
          message:
            "Database migration required: apply migration 20260415120000_add_grade_level_subjects before using predefined subjects.",
        });
      }
      next(error);
    }
  },

  async getArchivedSubjects(req, res, next) {
    try {
      const subjects = await predefinedSubjectsService.getArchivedSubjects();
      res.status(200).json({ data: subjects });
    } catch (error) {
      next(error);
    }
  },

  async unarchiveSubject(req, res, next) {
    try {
      await predefinedSubjectsService.unarchiveSubject(parseInt(req.params.subjectId, 10));
      res.status(200).json({ message: "Subject restored successfully" });
    } catch (error) {
      if (error.message === "Subject not found" || error.message === "Subject is not archived") {
        return res.status(404).json({ message: error.message });
      }
      next(error);
    }
  },
};

module.exports = predefinedSubjectsController;
