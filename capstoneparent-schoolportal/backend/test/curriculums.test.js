const test = require("node:test");
const assert = require("node:assert/strict");
const { assertEndReached } = require("../src/utils/curriculumRules");

const now = new Date(2026, 5, 15); // June 2026

test("inactive needs both end month and year", () => {
  assert.throws(() => assertEndReached({ curr_endmonth: null, curr_endyear: 2026 }, now), /before setting/);
  assert.throws(() => assertEndReached({ curr_endmonth: 3, curr_endyear: null }, now), /before setting/);
});

test("inactive needs the end month and year to be reached", () => {
  assert.throws(() => assertEndReached({ curr_endmonth: 7, curr_endyear: 2026 }, now), /reached/);
  assert.doesNotThrow(() => assertEndReached({ curr_endmonth: 6, curr_endyear: 2026 }, now));
  assert.doesNotThrow(() => assertEndReached({ curr_endmonth: 12, curr_endyear: 2025 }, now));
});

const { validationResult } = require("express-validator");
const { idParam, nameField } = require("../src/utils/curriculumRules");
const errorHandler = require("../src/middlewares/errorHandler");

const validationErrors = async (chain, req) => {
  await chain.run(req);
  return validationResult(req).array();
};

test("curriculum id rejects values beyond the 32-bit Int column", async () => {
  assert.equal((await validationErrors(idParam("id"), { params: { id: "99999999999" } })).length, 1);
  assert.equal((await validationErrors(idParam("id"), { params: { id: "0" } })).length, 1);
  assert.equal((await validationErrors(idParam("id"), { params: { id: "2147483647" } })).length, 0);
});

test("curriculum name must be a bounded string", async () => {
  assert.equal((await validationErrors(nameField(), { body: { curr_name: { a: 1 } } })).length, 1);
  assert.equal((await validationErrors(nameField(), { body: { curr_name: "a".repeat(101) } })).length, 1);
  assert.equal((await validationErrors(nameField(), { body: { curr_name: "   " } })).length, 1);
  assert.equal((await validationErrors(nameField(), { body: { curr_name: "K-12 2026" } })).length, 0);
});

test("error handler hides internal 5xx messages outside development", () => {
  const send = (env, err) => {
    const previous = process.env.NODE_ENV;
    const log = console.error;
    process.env.NODE_ENV = env;
    console.error = () => {};
    let out;
    const res = { status: (s) => ({ json: (b) => (out = { status: s, ...b }) }) };
    try {
      errorHandler(err, {}, res, () => {});
    } finally {
      process.env.NODE_ENV = previous;
      console.error = log;
    }
    return out;
  };
  const prismaLike = new Error("Invalid `prisma.x.findUnique()` invocation in /srv/app/service.js:38");
  assert.equal(send("production", prismaLike).message, "Internal server error");
  assert.equal(send("development", prismaLike).message, prismaLike.message);
  const clientError = Object.assign(new Error("Curriculum not found"), { status: 404 });
  assert.equal(send("production", clientError).message, "Curriculum not found");
});
