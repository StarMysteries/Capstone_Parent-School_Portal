// Pure rules for parent registration review. No DB access, so they are unit-tested.

const MISSING_DOCUMENT_KEYS = [
  "PARENT_BIRTH_CERTIFICATE",
  "GOVERNMENT_ID",
  "CHILD_BIRTH_CERTIFICATE",
];

// Reviewer decisions allowed on a PENDING registration.
const REVIEW_DECISIONS = ["VERIFIED", "NEEDS_REVISION", "DENIED"];

/**
 * Prisma `where` fragment limiting which registrations a user may review
 * (list, get, verify, revoke, view documents). Returns null when the user may
 * review none.
 *
 * - Admin/Principal: every registration except their own.
 * - Teacher: only registrations where ALL listed children are in a class the
 *   teacher advises (multi-child registrations spanning other advisers go to
 *   Admin/Principal), and never their own.
 */
function reviewScopeWhere(user) {
  const userId = user?.user_id;
  const roles = (user?.roles || []).map((r) => (typeof r === "string" ? r : r.role));
  const notOwn = { parent_id: { not: userId } };

  if (roles.includes("Admin") || roles.includes("Principal")) return notOwn;
  if (roles.includes("Teacher")) {
    return {
      AND: [
        notOwn,
        // `every` is vacuously true for zero students, so require at least one.
        { students: { some: {} } },
        {
          students: {
            every: {
              student: {
                class_lists: { some: { class_list: { class_adviser: userId } } },
              },
            },
          },
        },
      ],
    };
  }
  return null;
}

/** Throws a user-facing error when a review decision payload is invalid. */
function validateDecision({ status, remarks, missing_documents }) {
  if (!REVIEW_DECISIONS.includes(status)) {
    throw new Error("Invalid review decision");
  }
  const hasRemarks = typeof remarks === "string" && remarks.trim() !== "";
  if (status === "DENIED" && !hasRemarks) {
    throw new Error("Remarks are required when rejecting a registration");
  }
  if (status === "NEEDS_REVISION") {
    if (!hasRemarks) {
      throw new Error("Remarks are required when requesting a revision");
    }
    // Marking documents is optional; when given, every key must be valid.
    if (
      missing_documents != null &&
      (!Array.isArray(missing_documents) ||
        missing_documents.some((d) => !MISSING_DOCUMENT_KEYS.includes(d)))
    ) {
      throw new Error("Select at least one missing or invalid document");
    }
  }
}

// action -> { from: allowed current status, to: resulting status }
const TRANSITIONS = {
  VERIFIED: { from: "PENDING", to: "VERIFIED" },
  NEEDS_REVISION: { from: "PENDING", to: "NEEDS_REVISION" },
  DENIED: { from: "PENDING", to: "DENIED" },
  revoke: { from: "VERIFIED", to: "DENIED" },
  resubmit: { from: "NEEDS_REVISION", to: "PENDING" },
};

/** Returns the next status, or null when `action` is not allowed from `current`. */
function nextStatus(current, action) {
  const t = TRANSITIONS[action];
  return t && t.from === current ? t.to : null;
}

module.exports = {
  MISSING_DOCUMENT_KEYS,
  REVIEW_DECISIONS,
  TRANSITIONS,
  reviewScopeWhere,
  validateDecision,
  nextStatus,
};
