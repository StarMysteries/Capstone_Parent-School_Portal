const announcementsService = require("../services/announcements.service");

const announcementsController = {
  async getAllAnnouncements(req, res, next) {
    try {
      const { page = 1, limit = 10, type } = req.query;
      const userRoles = req.user.roles.map((r) => r.role);

      const result = await announcementsService.getAllAnnouncements({
        page,
        limit,
        type,
        userRoles,
      });

      res.status(200).json({
        data: result.announcements,
        pagination: result.pagination,
      });
    } catch (error) {
      next(error);
    }
  },

  async getAnnouncementById(req, res, next) {
    try {
      const { id } = req.params;
      const userRoles = req.user.roles.map((r) => r.role);
      const announcement = await announcementsService.getAnnouncementById(
        parseInt(id),
        userRoles,
      );

      res.status(200).json({
        data: announcement,
      });
    } catch (error) {
      if (error.message === "Announcement not found") {
        return res.status(404).json({ message: error.message });
      }
      next(error);
    }
  },

  async createAnnouncement(req, res, next) {
    try {
      const announcementData = {
        ...req.body,
        announced_by: req.user.user_id,
        files: req.files || [],
      };

      const announcement =
        await announcementsService.createAnnouncement(announcementData);

      res.status(201).json({
        message: "Announcement created successfully",
        data: announcement,
      });
    } catch (error) {
      if (error.message === "Announcing user not found") {
        return res.status(404).json({ message: error.message });
      }
      if (error.message === "Invalid attachment") {
        return res.status(400).json({ message: error.message });
      }
      next(error);
    }
  },

  async updateAnnouncement(req, res, next) {
    try {
      const { id } = req.params;
      const updateData = {
        ...req.body,
        files: req.files || [],
        updated_by: req.user.user_id,
        updater_roles: req.user.roles.map((r) => r.role),
      };

      const announcement = await announcementsService.updateAnnouncement(
        parseInt(id),
        updateData,
      );

      res.status(200).json({
        message: "Announcement updated successfully",
        data: announcement,
      });
    } catch (error) {
      if (error.message === "Announcement not found") {
        return res.status(404).json({ message: error.message });
      }
      if (error.message === "Updating user not found") {
        return res.status(404).json({ message: error.message });
      }
      if (error.message === "You are not authorized to edit this announcement") {
        return res.status(403).json({ message: error.message });
      }
      next(error);
    }
  },

  async deleteAnnouncement(req, res, next) {
    try {
      const { id } = req.params;
      await announcementsService.deleteAnnouncement(
        parseInt(id),
        req.user.user_id,
        req.user.roles.map((r) => r.role),
      );

      res.status(200).json({
        message: "Announcement deleted successfully",
      });
    } catch (error) {
      if (error.message === "Announcement not found") {
        return res.status(404).json({ message: error.message });
      }
      if (error.message === "You are not authorized to delete this announcement") {
        return res.status(403).json({ message: error.message });
      }
      next(error);
    }
  },
};

module.exports = announcementsController;
