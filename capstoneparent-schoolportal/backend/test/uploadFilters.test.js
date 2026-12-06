const { test } = require("node:test");
const assert = require("node:assert/strict");
const { imageFileFilter } = require("../src/utils/uploadFilters");

const run = (originalname, mimetype) => {
  let result;
  imageFileFilter({}, { originalname, mimetype }, (err, ok) => {
    result = { err, ok };
  });
  return result;
};

test("accepts jpg/png images", () => {
  assert.equal(run("a.PNG", "image/png").ok, true);
  assert.equal(run("a.jpeg", "image/jpeg").ok, true);
});

test("rejects non-images and mismatched extension/mime", () => {
  assert.equal(run("a.pdf", "application/pdf").err.status, 400);
  assert.equal(run("a.exe", "image/png").err.status, 400);
  assert.equal(run("a.png", "text/html").err.status, 400);
  assert.equal(run(undefined, "image/png").err.status, 400);
});
