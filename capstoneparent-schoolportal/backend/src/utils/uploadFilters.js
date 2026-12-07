const path = require("path");

const IMAGE_MIME_TYPES = ["image/jpeg", "image/png", "image/jpg"];
const IMAGE_EXTENSIONS = [".jpg", ".jpeg", ".png"];

// multer fileFilter: reject non-images before they are written to disk.
const imageFileFilter = (req, file, cb) => {
  const ext = path.extname(file.originalname || "").toLowerCase();
  if (IMAGE_MIME_TYPES.includes(file.mimetype) && IMAGE_EXTENSIONS.includes(ext)) {
    return cb(null, true);
  }
  const err = new Error("Only JPG and PNG images are allowed");
  err.status = 400;
  cb(err);
};

module.exports = { imageFileFilter };
