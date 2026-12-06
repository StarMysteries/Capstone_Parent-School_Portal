const prisma = require("../config/database");
const {
  withIdempotencyKey,
  sendStaffAccountCreatedEmail,
  sendParentVerifiedEmail,
  sendParentDeniedEmail,
  sendParentNeedsRevisionEmail,
  sendParentRevokedEmail,
} = require("../utils/emailUtil");
const { deleteFileQuietly } = require("../utils/supabaseStorage");
const { decryptSecret } = require("../utils/payloadCrypto");

// Email helpers resolve to false when sending fails; a job must throw so it is retried.
const mustSucceed = (label, ok) => {
  if (ok === false) throw new Error(`${label} failed`);
};

// Skips the email when the registration moved on after the job was queued (for example
// verified, then revoked), so a late retry never sends a message that is no longer true.
const registrationStillHas = async (pr_id, status) => {
  if (!pr_id) return true;
  const current = await prisma.parentRegistration.findUnique({
    where: { pr_id },
    select: { status: true },
  });
  return current?.status === status;
};

const parentEmail = (label, expectedStatus, send) => async (data, { jobId }) => {
  if (!(await registrationStillHas(data.pr_id, expectedStatus))) return;
  await withIdempotencyKey(jobId, async () => mustSucceed(label, await send(data)));
};

const emailHandlers = {
  staff_account: async (data, { jobId }) =>
    withIdempotencyKey(jobId, async () =>
      mustSucceed(
        "staff account email",
        await sendStaffAccountCreatedEmail(data.email, {
          name: data.name,
          roles: data.roles,
          temporaryPassword: decryptSecret(data.temporaryPassword),
        }),
      ),
    ),
  parent_verified: parentEmail("verified email", "VERIFIED", (d) =>
    sendParentVerifiedEmail(d.email, d.parentName, d.studentNames, { wasAlreadyActive: d.wasAlreadyActive }),
  ),
  parent_denied: parentEmail("denied email", "DENIED", (d) =>
    sendParentDeniedEmail(d.email, d.parentName, d.remarks),
  ),
  parent_needs_revision: parentEmail("revision email", "NEEDS_REVISION", (d) =>
    sendParentNeedsRevisionEmail(d.email, d.parentName, d.remarks, d.missingDocuments),
  ),
  parent_revoked: parentEmail("revoke email", "DENIED", (d) =>
    sendParentRevokedEmail(d.email, d.parentName, d.remarks),
  ),
};

const fileHandlers = {
  // Deleting an object that is already gone succeeds, so a repeat delivery is harmless.
  cleanup_registration_files: async (data) => {
    // Required here: parents.service is large and only this job needs it.
    const parentsService = require("../services/parents.service");
    await parentsService.deleteRegistrationFiles(data.files);
  },
  delete_file: async (data) => mustSucceed("file delete", await deleteFileQuietly(data.fileUrl, data.logContext)),
};

module.exports = { emailHandlers, fileHandlers };
