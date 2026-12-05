const { test } = require("node:test");
const assert = require("node:assert/strict");
const {
  reviewScopeWhere,
  validateDecision,
  nextStatus,
} = require("../src/services/parents.rules");

const user = (user_id, ...roles) => ({ user_id, roles: roles.map((role) => ({ role })) });

test("admin/principal scope: all registrations except own", () => {
  assert.deepEqual(reviewScopeWhere(user(1, "Admin")), { parent_id: { not: 1 } });
  assert.deepEqual(reviewScopeWhere(user(2, "Principal")), { parent_id: { not: 2 } });
  // Admin wins over Teacher when both roles are held.
  assert.deepEqual(reviewScopeWhere(user(3, "Teacher", "Admin")), { parent_id: { not: 3 } });
});

test("teacher scope: not own, >=1 child, every child in own advisory class", () => {
  const where = reviewScopeWhere(user(7, "Teacher"));
  assert.deepEqual(where.AND[0], { parent_id: { not: 7 } });
  assert.deepEqual(where.AND[1], { students: { some: {} } });
  assert.deepEqual(where.AND[2], {
    students: {
      every: { student: { class_lists: { some: { class_list: { class_adviser: 7 } } } } },
    },
  });
});

test("non-reviewer roles get no scope", () => {
  assert.equal(reviewScopeWhere(user(9, "Parent")), null);
  assert.equal(reviewScopeWhere(user(9, "Librarian")), null);
  assert.equal(reviewScopeWhere(undefined), null);
});

test("transitions", () => {
  for (const d of ["VERIFIED", "NEEDS_REVISION", "DENIED"]) {
    assert.equal(nextStatus("PENDING", d), d);
    assert.equal(nextStatus("VERIFIED", d), null);
    assert.equal(nextStatus("DENIED", d), null);
    assert.equal(nextStatus("NEEDS_REVISION", d), null);
  }
  assert.equal(nextStatus("VERIFIED", "revoke"), "DENIED");
  assert.equal(nextStatus("PENDING", "revoke"), null);
  assert.equal(nextStatus("NEEDS_REVISION", "resubmit"), "PENDING");
  // Rejected is final.
  assert.equal(nextStatus("DENIED", "resubmit"), null);
  assert.equal(nextStatus("PENDING", "resubmit"), null);
  assert.equal(nextStatus("PENDING", "bogus"), null);
});

test("decision validation", () => {
  assert.doesNotThrow(() => validateDecision({ status: "VERIFIED" }));
  assert.throws(() => validateDecision({ status: "PENDING" }), /Invalid review decision/);
  assert.throws(() => validateDecision({ status: "DENIED", remarks: "  " }), /Remarks are required/);
  assert.doesNotThrow(() => validateDecision({ status: "DENIED", remarks: "fake docs" }));
  assert.throws(
    () => validateDecision({ status: "NEEDS_REVISION", missing_documents: ["GOVERNMENT_ID"] }),
    /Remarks are required/,
  );
  // No documents marked is allowed: parent resubmits without uploads.
  assert.doesNotThrow(() =>
    validateDecision({ status: "NEEDS_REVISION", remarks: "blurry", missing_documents: [] }),
  );
  assert.doesNotThrow(() => validateDecision({ status: "NEEDS_REVISION", remarks: "blurry" }));
  assert.throws(
    () => validateDecision({ status: "NEEDS_REVISION", remarks: "x", missing_documents: ["NOPE"] }),
    /missing or invalid document/,
  );
  assert.doesNotThrow(() =>
    validateDecision({
      status: "NEEDS_REVISION",
      remarks: "blurry",
      missing_documents: ["CHILD_BIRTH_CERTIFICATE"],
    }),
  );
});
