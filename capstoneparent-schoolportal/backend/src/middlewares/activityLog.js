const LOGGED_ROLES = ["Teacher", "Librarian", "Principal"];
const VERBS = { POST: "Created", PUT: "Updated", PATCH: "Updated", DELETE: "Deleted" };

// "/api/classes/12/grades" -> "classes grades" (ids and the /api prefix dropped)
const describe = (method, url) => {
  const segments = url
    .split("?")[0]
    .split("/")
    .filter((seg) => seg && seg !== "api" && !/^\d+$/.test(seg));
  return `${VERBS[method]} ${segments.join(" ") || "record"}`;
};

/**
 * Records every successful write (POST/PUT/PATCH/DELETE) made by a Teacher,
 * Librarian or Principal so an Admin can review it. Mount before the routers:
 * req.user is set later by `authenticate`, so it is read when the response ends.
 * Admin actions are not logged, and a logging failure never affects the request.
 */
const activityLogger = (req, res, next) => {
  if (!VERBS[req.method]) return next();

  res.on("finish", async () => {
    try {
      const user = req.user;
      if (!user || res.statusCode >= 400) return;
      const roles = user.roles.map((r) => r.role);
      if (roles.includes("Admin")) return;
      const actorRoles = roles.filter((r) => LOGGED_ROLES.includes(r));
      if (!actorRoles.length) return;

      // Required here so importing this module (e.g. in tests) does not open a DB connection.
      const prisma = require("../config/database");
      await prisma.activityLog.create({
        data: {
          user_id: user.user_id,
          actor_name: `${user.fname} ${user.lname}`,
          actor_role: actorRoles.join(", "),
          action: describe(req.method, req.originalUrl),
          method: req.method,
          path: req.originalUrl.split("?")[0],
          status_code: res.statusCode,
        },
      });
    } catch (err) {
      // A throw inside an event handler would crash the process.
      console.error("[activityLog] failed to record", err);
    }
  });
  next();
};

module.exports = { activityLogger, describe };
