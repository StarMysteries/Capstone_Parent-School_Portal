const test = require("node:test");
const assert = require("node:assert/strict");
const bcrypt = require("bcrypt");

// The Prisma singleton connects on load; swap in a fake before auth.service requires it.
const dbPath = require.resolve("../src/config/database");
const fakeDb = { user: { findUnique: async () => null } };
require.cache[dbPath] = { id: dbPath, filename: dbPath, loaded: true, exports: fakeDb };
process.env.JWT_SECRET = "test-secret";
process.env.RESEND_API_KEY ||= "re_test"; // emailUtil builds its client on load; nothing is sent

const authService = require("../src/services/auth.service");

test("login with unknown email still runs a bcrypt compare (no timing oracle)", async () => {
  const original = bcrypt.compare;
  let compared = 0;
  bcrypt.compare = async (...args) => {
    compared += 1;
    return original.apply(bcrypt, args);
  };
  try {
    await assert.rejects(() => authService.login("nobody@example.com", "whatever", null), {
      message: "Invalid email or password",
    });
    assert.equal(compared, 1);
  } finally {
    bcrypt.compare = original;
  }
});

test("login wrong password and unknown email give the same error", async () => {
  fakeDb.user.findUnique = async () => ({
    user_id: 1,
    email: "a@b.c",
    password: await bcrypt.hash("right-password", 4),
    account_status: "Active",
    roles: [{ role: "Teacher" }],
  });
  await assert.rejects(() => authService.login("a@b.c", "wrong-password", null), {
    message: "Invalid email or password",
  });
});
