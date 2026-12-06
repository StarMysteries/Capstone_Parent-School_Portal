const errorHandler = (err, req, res, next) => {
  console.error("Error:", err);

  // Multer upload errors
  if (err.name === "MulterError") {
    if (err.code === "LIMIT_FILE_SIZE") {
      return res.status(413).json({
        message: "File is too large. Maximum allowed size is 5MB per file.",
      });
    }
    if (err.code === "LIMIT_FILE_COUNT" || err.code === "LIMIT_UNEXPECTED_FILE") {
      return res.status(400).json({
        message: "Too many files uploaded. Maximum allowed is 10 files.",
      });
    }
    return res.status(400).json({ message: err.message });
  }

  // Prisma errors
  if (err.code === "P2002") {
    return res.status(409).json({
      error: "A record with this value already exists",
      field: err.meta?.target,
    });
  }

  if (err.code === "P2025") {
    return res.status(404).json({
      error: "Record not found",
    });
  }

  // Validation errors
  if (err.name === "ValidationError") {
    return res.status(400).json({
      error: "Validation failed",
      details: err.details,
    });
  }

  // JWT errors
  if (err.name === "JsonWebTokenError") {
    return res.status(401).json({ error: "Invalid token" });
  }

  if (err.name === "TokenExpiredError") {
    return res.status(401).json({ error: "Token expired" });
  }

  // Default error. Unexpected 5xx errors (e.g. Prisma messages with file paths and
  // queries) are only detailed in development; clients get a generic message otherwise.
  const status = err.status || 500;
  const isDev = process.env.NODE_ENV === "development";
  const message = status >= 500 && !isDev ? "Internal server error" : err.message || "Internal server error";
  res.status(status).json({
    message,
    error: message,
    ...(isDev && { stack: err.stack }),
  });
};

module.exports = errorHandler;
