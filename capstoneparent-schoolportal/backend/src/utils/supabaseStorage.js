const { queueFileDelete } = require("../services/jobs.service");
const { createClient } = require("@supabase/supabase-js");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

/**
 * HOW TO SET UP THE BUCKET (one-time manual step):
 *
 *   1. Supabase Dashboard → Storage → New Bucket
 *   2. Name buckets to match your dedicated env vars:
 *      SUPABASE_BUCKET_PARENT, SUPABASE_BUCKET_ANNOUNCEMENTS,
 *      SUPABASE_BUCKET_PFP, SUPABASE_BUCKET_EVENTS, SUPABASE_BUCKET_ABOUT_US,
 *      SUPABASE_BUCKET_TEACHER
 *   3. Leave it PRIVATE (do NOT toggle "Public bucket")
 *   4. Click Create
 *
 * We never create the bucket programmatically — Supabase returns 405 Method
 * Not Allowed when you call createBucket() even with a service role key.
 * The bucket must exist before the server starts uploading.
 *
 * ALLOWED FILE TYPES:
 *   - parent docs + announcements: jpg, jpeg, png, pdf
 *   - profile photo + events + about-us assets: jpg, jpeg, png
 *
 * SIGNED URLS:
 *   Private buckets require a signed URL for every file read. We generate one
 *   immediately after upload and store it in File.file_path so reads need no
 *   extra Supabase call. Supabase caps signed URLs at 2 years max.
 */

const IMAGE_MIME_TYPES = ["image/jpeg", "image/png", "image/jpg"];
const IMAGE_EXTENSIONS = [".jpg", ".jpeg", ".png"];
const PDF_MIME_TYPES = ["application/pdf"];
const PDF_EXTENSIONS = [".pdf"];

// Supabase's maximum allowed expiry for signed URLs is 2 years
const TWO_YEARS_IN_SECONDS = 2 * 365 * 24 * 60 * 60; // 63,072,000

const _parsed = parseInt(
  process.env.SUPABASE_SIGNED_URL_EXPIRES_IN ?? process.env.SIGNED_URL_EXPIRES_IN,
  10,
);
const expiresIn =
  Number.isInteger(_parsed) && _parsed > 0
    ? Math.min(_parsed, TWO_YEARS_IN_SECONDS)
    : TWO_YEARS_IN_SECONDS;

// Parent identity documents get 7-day URLs by default (604,800s), matching pending registration TTL.
const DEFAULT_PARENT_DOC_URL_TTL_SECONDS = 604800;
const _parsedParentDocTtl = parseInt(process.env.PARENT_DOC_URL_TTL_SECONDS, 10);
const PARENT_DOC_URL_TTL_SECONDS =
  Number.isInteger(_parsedParentDocTtl) && _parsedParentDocTtl > 0
    ? Math.min(_parsedParentDocTtl, TWO_YEARS_IN_SECONDS)
    : DEFAULT_PARENT_DOC_URL_TTL_SECONDS;

const STORAGE_TARGETS = {
  parent_docs: {
    envVar: "SUPABASE_BUCKET_PARENT",
    fallbackBucket: process.env.SUPABASE_BUCKET || "parent-docs",
    allowedMimeTypes: [...IMAGE_MIME_TYPES, ...PDF_MIME_TYPES],
    allowedExtensions: [...IMAGE_EXTENSIONS, ...PDF_EXTENSIONS],
    displayName: "parent docs",
    signedUrlTtlSeconds: PARENT_DOC_URL_TTL_SECONDS,
  },
  announcements: {
    envVar: "SUPABASE_BUCKET_ANNOUNCEMENTS",
    fallbackBucket: "announcements-files",
    allowedMimeTypes: [...IMAGE_MIME_TYPES, ...PDF_MIME_TYPES],
    allowedExtensions: [...IMAGE_EXTENSIONS, ...PDF_EXTENSIONS],
    displayName: "announcements",
  },
  profile_photo: {
    envVar: "SUPABASE_BUCKET_PFP",
    fallbackBucket: "user-pfp",
    allowedMimeTypes: [...IMAGE_MIME_TYPES],
    allowedExtensions: [...IMAGE_EXTENSIONS],
    displayName: "profile photo",
  },
  events: {
    envVar: "SUPABASE_BUCKET_EVENTS",
    fallbackBucket: "events-pics",
    allowedMimeTypes: [...IMAGE_MIME_TYPES],
    allowedExtensions: [...IMAGE_EXTENSIONS],
    displayName: "events",
  },
  about_us: {
    envVar: "SUPABASE_BUCKET_ABOUT_US",
    fallbackBucket: "about-us-pics",
    allowedMimeTypes: [...IMAGE_MIME_TYPES],
    allowedExtensions: [...IMAGE_EXTENSIONS],
    displayName: "about us",
  },
  teacher_files: {
    envVar: "SUPABASE_BUCKET_TEACHER",
    fallbackBucket: "teacher-files",
    allowedMimeTypes: [...IMAGE_MIME_TYPES],
    allowedExtensions: [...IMAGE_EXTENSIONS],
    displayName: "teacher files",
  },
};

let _supabase = null;

const getClient = () => {
  if (_supabase) return _supabase;

  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!url)
    throw new Error(
      "Missing env var: SUPABASE_URL — add it to your .env file.",
    );
  if (!key)
    throw new Error(
      "Missing env var: SUPABASE_SERVICE_ROLE_KEY — add it to your .env file.",
    );

  _supabase = createClient(url, key, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });

  return _supabase;
};

const parseSupabaseStorageUrl = (fileUrl) => {
  if (!fileUrl || typeof fileUrl !== "string") return null;

  try {
    const parsed = new URL(fileUrl);
    const patterns = [
      /\/storage\/v1\/object\/sign\/([^/]+)\/(.+)$/,
      /\/storage\/v1\/object\/public\/([^/]+)\/(.+)$/,
      /\/storage\/v1\/object\/authenticated\/([^/]+)\/(.+)$/,
      /\/storage\/v1\/object\/([^/]+)\/(.+)$/,
    ];

    for (const pattern of patterns) {
      const match = parsed.pathname.match(pattern);
      if (!match) continue;
      const bucket = decodeURIComponent(match[1]);
      const key = decodeURIComponent(match[2]);
      return { bucket, key };
    }

    return null;
  } catch (_) {
    return null;
  }
};

// With an explicit ttlSeconds, failures return null instead of the stored URL
// so a long-lived URL is never handed out in place of a short one.
// Seconds until a Supabase signed URL's JWT expires (null if not a signed URL).
const signedUrlSecondsLeft = (fileUrl) => {
  try {
    const url = new URL(fileUrl);
    if (!url.pathname.includes("/object/sign/")) return null;
    const payload = url.searchParams.get("token")?.split(".")[1];
    const exp = JSON.parse(Buffer.from(payload, "base64url").toString()).exp;
    return Number.isFinite(exp) ? exp - Date.now() / 1000 : null;
  } catch (_) {
    return null;
  }
};

const refreshSignedUrl = async (fileUrl, ttlSeconds) => {
  // Skip the Storage round-trip while the stored URL still has at least half the
  // requested TTL left (and no more than the TTL, so long-lived URLs are still replaced).
  if (ttlSeconds) {
    const left = signedUrlSecondsLeft(fileUrl);
    if (left !== null && left >= ttlSeconds / 2 && left <= ttlSeconds) return fileUrl;
  }
  const fallback = ttlSeconds ? null : fileUrl || null;
  const supabase = getClient();
  const parsedStorageRef = parseSupabaseStorageUrl(fileUrl);

  if (!parsedStorageRef?.bucket || !parsedStorageRef?.key) {
    return fallback;
  }

  try {
    const { data, error } = await supabase.storage
      .from(parsedStorageRef.bucket)
      .createSignedUrl(parsedStorageRef.key, Math.floor(ttlSeconds || expiresIn));

    if (error || !data?.signedUrl) {
      console.error(
        `[supabaseStorage] Failed to refresh signed URL (bucket=${parsedStorageRef.bucket}, key=${parsedStorageRef.key}): ${error?.message ?? "no URL returned"}`,
      );
      return fallback;
    }

    return data.signedUrl;
  } catch (error) {
    console.error(
      `[supabaseStorage] Exception while refreshing signed URL (bucket=${parsedStorageRef.bucket}, key=${parsedStorageRef.key}): ${error?.message ?? "unknown error"}`,
    );
    return fallback;
  }
};

const createSignedUrlForPath = async (bucket, key, ttlInSeconds = expiresIn) => {
  if (!bucket || !key) {
    throw new Error("Bucket and file path are required to create a signed URL.");
  }

  const supabase = getClient();
  const { data, error } = await supabase.storage
    .from(bucket)
    .createSignedUrl(key, Math.floor(ttlInSeconds));

  if (error || !data?.signedUrl) {
    throw storageUnavailableError(
      `Signed URL generation failed (bucket=${bucket}, key=${key}): ${error?.message ?? "no URL returned"}`,
    );
  }

  return data.signedUrl;
};

/** Downloads a stored object (e.g. an .xlsx template) as a Buffer. */
const downloadFileBuffer = async (bucket, key) => {
  const { data, error } = await getClient().storage.from(bucket).download(key);
  if (error || !data) {
    throw storageUnavailableError(
      `Download failed (bucket=${bucket}, key=${key}): ${error?.message ?? "no data returned"}`,
    );
  }
  return Buffer.from(await data.arrayBuffer());
};

/**
 * Upload a single multer file object to Supabase Storage and return a signed URL.
 *
 * Flow:
 *   1. Validate file type (jpg, jpeg, png, pdf only)
 *   2. Read the multer temp file from disk
 *   3. Upload to Supabase Storage
 *   4. Delete the multer temp file
 *   5. Generate a signed URL and return it — caller stores this in File.file_path
 *
 * @param {{ path: string, originalname: string, mimetype: string, size: number }} file
 * @returns {Promise<string>} signed URL
 */
const resolveStorageTarget = (targetKey = "parent_docs") => {
  const target = STORAGE_TARGETS[targetKey];
  if (!target) {
    throw new Error(`Invalid storage target: ${targetKey}`);
  }

  const bucket = process.env[target.envVar] || target.fallbackBucket;
  if (!bucket) {
    throw new Error(
      `Missing bucket config for ${target.displayName}. Set ${target.envVar} in .env.`,
    );
  }

  return { ...target, bucket };
};

const isValidFileType = (file, target) => {
  const ext = path.extname(file.originalname).toLowerCase();
  return (
    target.allowedExtensions.includes(ext) &&
    target.allowedMimeTypes.includes(file.mimetype)
  );
};

const removeTempFile = async (file) => {
  if (!file || !file.path) return;
  try {
    await fs.promises.unlink(file.path);
  } catch (_) {}
};

// Storage failures are infrastructure problems, not client errors: log the
// real cause (bucket/key only) and surface a generic 502 to the caller.
const storageUnavailableError = (logMessage) => {
  console.error(`[supabaseStorage] ${logMessage}`);
  const err = new Error("File storage is unavailable. Please try again.");
  err.status = 502;
  return err;
};

// Uploads one file and returns the signed URL plus its location.
const uploadOne = async (file, targetKey) => {
  // The temp file is removed no matter how this function exits.
  try {
    const supabase = getClient();
    const target = resolveStorageTarget(targetKey);

    // Validate file type before touching Supabase
    const ext = path.extname(file.originalname).toLowerCase();
    if (!isValidFileType(file, target)) {
      const allowed = target.allowedExtensions.join(", ");
      throw new Error(
        `Invalid file type for ${target.displayName}: ${file.originalname}. Allowed extensions: ${allowed}.`,
      );
    }

    // Collision-proof storage key that preserves the original extension
    const storageKey = `${Date.now()}_${crypto.randomBytes(8).toString("hex")}${ext}`;

    const fileBuffer = file.buffer ?? (await fs.promises.readFile(file.path));

    const { error: uploadError } = await supabase.storage
      .from(target.bucket)
      .upload(storageKey, fileBuffer, {
        contentType: file.mimetype,
        upsert: false,
      });

    if (uploadError) {
      throw storageUnavailableError(
        `Upload failed (bucket=${target.bucket}, key=${storageKey}): ${uploadError.message}`,
      );
    }

    // Math.floor guarantees a whole integer is passed — Supabase rejects floats
    const { data: signedData, error: signedError } = await supabase.storage
      .from(target.bucket)
      .createSignedUrl(storageKey, Math.floor(target.signedUrlTtlSeconds || expiresIn));

    if (signedError || !signedData?.signedUrl) {
      // The object exists but cannot be referenced: remove it.
      try {
        await supabase.storage.from(target.bucket).remove([storageKey]);
      } catch (_) {}
      throw storageUnavailableError(
        `Signed URL generation failed (bucket=${target.bucket}, key=${storageKey}): ${signedError?.message ?? "no URL returned"}`,
      );
    }

    return { url: signedData.signedUrl, bucket: target.bucket, key: storageKey };
  } finally {
    await removeTempFile(file);
  }
};

const uploadFile = async (file, targetKey = "parent_docs") => {
  const { url } = await uploadOne(file, targetKey);
  return url;
};

/**
 * Upload multiple multer file objects to Supabase Storage in parallel.
 *
 * All files are uploaded concurrently. If any single file fails (invalid
 * type, upload error, signed URL error), the objects that were already
 * uploaded are deleted so none are left orphaned, every temp file is
 * removed, and the first failure is thrown.
 *
 * @param {{ path: string, originalname: string, mimetype: string, size: number }[]} files
 * @returns {Promise<string[]>} array of signed URLs in the same order as input files
 */
const uploadFiles = async (files, targetKey = "parent_docs") => {
  if (!files || files.length === 0) return [];

  const results = await Promise.allSettled(
    files.map((file) => uploadOne(file, targetKey)),
  );

  const failure = results.find((r) => r.status === "rejected");
  if (failure) {
    await Promise.all(
      results
        .filter((r) => r.status === "fulfilled")
        .map((r) => deleteFileQuietly(r.value.url, "supabaseStorage.uploadFiles")),
    );
    throw failure.reason;
  }

  return results.map((r) => r.value.url);
};

const describeStorageRef = (fileUrl) => {
  const ref = parseSupabaseStorageUrl(fileUrl);
  return ref ? `bucket=${ref.bucket}, key=${ref.key}` : "unparseable reference";
};

const getAllowedBuckets = () =>
  new Set(
    Object.values(STORAGE_TARGETS)
      .map((target) => process.env[target.envVar] || target.fallbackBucket)
      .filter(Boolean),
  );

/**
 * Delete the storage object a stored URL points to.
 * Only deletes when the URL host matches SUPABASE_URL and the bucket is one of
 * the configured buckets. Returns false (without deleting) otherwise.
 */
const deleteFileByUrl = async (fileUrl) => {
  const parsedStorageRef = parseSupabaseStorageUrl(fileUrl);

  if (!parsedStorageRef?.bucket || !parsedStorageRef?.key) {
    return false;
  }

  let urlHost;
  let configuredHost;
  try {
    urlHost = new URL(fileUrl).host;
    configuredHost = new URL(process.env.SUPABASE_URL).host;
  } catch (_) {
    console.warn("[supabaseStorage] Skipping delete: invalid file URL or SUPABASE_URL.");
    return false;
  }

  if (!urlHost || urlHost !== configuredHost) {
    console.warn(
      `[supabaseStorage] Skipping delete: host does not match SUPABASE_URL (bucket=${parsedStorageRef.bucket}, key=${parsedStorageRef.key}).`,
    );
    return false;
  }

  if (!getAllowedBuckets().has(parsedStorageRef.bucket)) {
    console.warn(
      `[supabaseStorage] Skipping delete: bucket not in configured allowlist (bucket=${parsedStorageRef.bucket}, key=${parsedStorageRef.key}).`,
    );
    return false;
  }

  const supabase = getClient();
  const { error } = await supabase.storage
    .from(parsedStorageRef.bucket)
    .remove([parsedStorageRef.key]);
  if (error) {
    throw storageUnavailableError(
      `File delete failed (bucket=${parsedStorageRef.bucket}, key=${parsedStorageRef.key}): ${error.message}`,
    );
  }

  return true;
};

/**
 * Best-effort delete for use AFTER the database change has committed.
 * Never throws; failures are logged with bucket and key only.
 */
const deleteFileQuietly = async (fileUrl, logContext = "supabaseStorage") => {
  if (!fileUrl) return false;
  try {
    const deleted = await deleteFileByUrl(fileUrl);
    if (!deleted) {
      console.warn(
        `[${logContext}] Storage object not deleted (${describeStorageRef(fileUrl)}).`,
      );
    }
    return deleted;
  } catch (error) {
    console.error(
      `[${logContext}] Failed deleting storage object (${describeStorageRef(fileUrl)}): ${error.message}`,
    );
    return false;
  }
};

/**
 * Replace a stored file safely:
 *   1. upload the new file (when provided)
 *   2. run persist(newUrl) to write the database change
 *   3. delete the previous object only after persist succeeds
 * If persist throws, the newly uploaded object is deleted and the previous
 * object is kept. persist receives null when no file was provided.
 */
const applyFileReplacement = async ({
  file,
  previousFileUrl,
  targetKey = "parent_docs",
  logContext = "supabaseStorage",
  persist,
}) => {
  const nextFileUrl = file ? await uploadFile(file, targetKey) : null;

  let result;
  try {
    result = await persist(nextFileUrl);
  } catch (error) {
    if (nextFileUrl) await deleteFileQuietly(nextFileUrl, logContext);
    throw error;
  }

  if (nextFileUrl && previousFileUrl && previousFileUrl !== nextFileUrl) {
    await queueFileDelete(previousFileUrl, logContext);
  }

  return result;
};

/**
 * Delete File rows (and their storage objects) that are no longer referenced
 * by any announcement or parent registration. Call after the referencing
 * rows/links have been removed. Returns the file paths of the deleted rows.
 * Storage deletion happens after the row delete and never throws; with
 * { deferStorage: true } it is skipped so the caller can delete the objects
 * itself once its own database work has committed.
 */
const deleteOrphanedFiles = async (
  prisma,
  fileIds = [],
  logContext = "supabaseStorage",
  { deferStorage = false } = {},
) => {
  if (!fileIds.length) return [];

  const candidates = await prisma.file.findMany({
    where: { file_id: { in: fileIds } },
    select: {
      file_id: true,
      file_path: true,
      _count: { select: { announcements: true, parent_child_files: true } },
    },
  });

  const orphaned = candidates.filter(
    (f) => f._count.announcements === 0 && f._count.parent_child_files === 0,
  );
  if (!orphaned.length) return [];

  const paths = orphaned.map((f) => f.file_path);
  // The rows and the storage delete jobs commit together, so no object is forgotten.
  await prisma.$transaction(async (tx) => {
    await tx.file.deleteMany({ where: { file_id: { in: orphaned.map((f) => f.file_id) } } });
    if (!deferStorage) {
      for (const p of paths) await queueFileDelete(p, logContext, { tx });
    }
  });
  return paths;
};

module.exports = {
  uploadFile,
  uploadFiles,
  deleteFileByUrl,
  deleteFileQuietly,
  applyFileReplacement,
  deleteOrphanedFiles,
  refreshSignedUrl,
  PARENT_DOC_URL_TTL_SECONDS,
  createSignedUrlForPath,
  downloadFileBuffer,
  STORAGE_TARGETS,
};
