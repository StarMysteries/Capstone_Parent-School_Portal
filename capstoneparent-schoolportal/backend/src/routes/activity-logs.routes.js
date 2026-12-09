const express = require("express");
const prisma = require("../config/database");
const { authenticate, authorize } = require("../middlewares/auth");
const { clampLimit } = require("../utils/pagination");

const router = express.Router();

const ROLES = ["Teacher", "Librarian", "Principal"];

router.get("/", authenticate, authorize("Admin"), async (req, res, next) => {
  try {
    const page = Math.max(parseInt(req.query.page, 10) || 1, 1);
    const limit = clampLimit(req.query.limit, 100);
    const where = ROLES.includes(req.query.role)
      ? { actor_role: { contains: req.query.role } }
      : {};

    const [data, total] = await Promise.all([
      prisma.activityLog.findMany({
        where,
        orderBy: { created_at: "desc" },
        skip: (page - 1) * limit,
        take: limit,
      }),
      prisma.activityLog.count({ where }),
    ]);

    res.status(200).json({
      data,
      pagination: { total, page, limit, totalPages: Math.ceil(total / limit) },
    });
  } catch (error) {
    next(error);
  }
});

module.exports = router;
