const fs = require('fs');
const { validationResult } = require('express-validator');

// Drop any multer temp files so a rejected request leaves nothing on disk.
const removeUploadedFiles = async (req) => {
  const uploaded = [];
  if (req.file) uploaded.push(req.file);
  if (Array.isArray(req.files)) {
    uploaded.push(...req.files);
  } else if (req.files && typeof req.files === 'object') {
    for (const list of Object.values(req.files)) uploaded.push(...list);
  }
  await Promise.all(
    uploaded.map((f) =>
      f && f.path ? fs.promises.unlink(f.path).catch(() => {}) : null,
    ),
  );
};

// Never echo submitted values (passwords, OTP codes) back in error details.
const formatError = (error) => {
  const { value, ...rest } = error;
  return rest;
};

const validate = async (req, res, next) => {
  const errors = validationResult(req).formatWith(formatError);

  if (!errors.isEmpty()) {
    await removeUploadedFiles(req);
    return res.status(400).json({
      error: 'Validation failed',
      details: errors.array()
    });
  }

  next();
};

module.exports = validate;
