const { randomUUID } = require("crypto");
const { QUEUES, enqueue } = require("./queue.service");
const { runInBackground } = require("../utils/backgroundJobs");
const { encryptSecret } = require("../utils/payloadCrypto");

// What the API enqueues. Job handlers live in workers/handlers.js; payloads are { type, jobId, data }.
// With `tx` the job is stored in the caller's transaction (all or nothing). Without it the job
// is best-effort and falls back to the old in-process runner if the queue is unavailable.
const message = (type, data) => ({ type, jobId: randomUUID(), data });

const queueEmail = (type, data, { tx } = {}) => enqueue(QUEUES.EMAIL, message(type, data), { tx });

const queueStaffAccountEmail = (email, { name, roles, temporaryPassword }, { tx } = {}) =>
  queueEmail(
    "staff_account",
    { email, name, roles, temporaryPassword: encryptSecret(temporaryPassword) },
    { tx },
  );

// Removes the registration's File links and then any file nothing else references. The worker
// runs it with parents.service, so a repeat delivery finds nothing left to delete.
const queueFileCleanup = (files, { tx } = {}) =>
  enqueue(QUEUES.FILES, message("cleanup_registration_files", { files }), { tx });

const queueFileDelete = async (fileUrl, logContext, { tx } = {}) => {
  if (!fileUrl) return;
  const payload = message("delete_file", { fileUrl, logContext });
  if (tx) {
    await enqueue(QUEUES.FILES, payload, { tx });
    return;
  }
  try {
    await enqueue(QUEUES.FILES, payload);
  } catch (error) {
    console.error(`[jobs] could not queue file delete (${logContext}): ${error.message}; deleting in-process`);
    // Required lazily: supabaseStorage itself queues deletes through this module.
    const { deleteFileQuietly } = require("../utils/supabaseStorage");
    runInBackground(`delete file (${logContext})`, () => deleteFileQuietly(fileUrl, logContext));
  }
};

module.exports = { queueFileCleanup, queueEmail, queueStaffAccountEmail, queueFileDelete };
