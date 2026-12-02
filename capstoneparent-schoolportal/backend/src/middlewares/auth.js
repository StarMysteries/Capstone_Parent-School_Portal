const jwt = require("jsonwebtoken");
const prisma = require("../config/database");

/**
 * Verify JWT token
 */
const authenticate = async (req, res, next) => {
  try {
    const token = req.headers.authorization?.split(" ")[1] || req.cookies?.token;

    if (!token) {
      return res.status(401).json({ error: "Access token is missing" });
    }

    const decoded = jwt.verify(token, process.env.JWT_SECRET);

    const user = await prisma.user.findUnique({
      where: { user_id: decoded.userId },
      select: {
        user_id: true,
        email: true,
        fname: true,
        lname: true,
        account_status: true,
        roles: true,
      },
    });

    if (!user) {
      return res.status(401).json({ error: "User not found" });
    }

    // Parents stay Inactive while their registration is pending verification
    // and still need a token; other roles are blocked until activated.
    const isParent = user.roles.some((r) => r.role === "Parent");
    if (user.account_status === "Inactive" && !isParent) {
      return res.status(403).json({ message: "Account is inactive" });
    }

    req.user = user;
    next();
  } catch (error) {
    if (error.name === "JsonWebTokenError") {
      return res.status(401).json({ error: "Invalid token" });
    }
    if (error.name === "TokenExpiredError") {
      return res.status(401).json({ error: "Token expired" });
    }
    next(error);
  }
};

/**
 * Check if user has required role
 */
const authorize = (...roles) => {
  return (req, res, next) => {
    const userRoles = req.user.roles.map((r) => r.role);

    const hasRole = roles.some((role) => userRoles.includes(role));

    if (!hasRole) {
      return res.status(403).json({ error: "Insufficient permissions" });
    }

    next();
  };
};

/**
 * Allow only the account owner (matching :id param) or an Admin
 */
const requireSelfOrAdmin = (req, res, next) => {
  const isAdmin = req.user.roles.some((r) => r.role === "Admin");
  if (isAdmin || req.user.user_id === Number(req.params.id)) {
    return next();
  }
  return res.status(403).json({ message: "Insufficient permissions" });
};

module.exports = {
  authenticate,
  authorize,
  requireSelfOrAdmin,
};
