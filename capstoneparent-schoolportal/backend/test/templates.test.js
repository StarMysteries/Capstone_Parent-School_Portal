const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const express = require("express");
const { readXlsx, firstWorksheet, readSheetRows, XLSX_MIME_TYPE } = require("../src/utils/spreadsheet");

// Stub auth so the route can be exercised without a database or token.
const authPath = require.resolve("../src/middlewares/auth");
require.cache[authPath] = {
  id: authPath,
  filename: authPath,
  loaded: true,
  exports: { authenticate: (req, res, next) => next(), authorize: () => (req, res, next) => next() },
};

let server, base;

before(async () => {
  const app = express();
  app.use("/api/templates", require("../src/routes/templates.routes"));
  server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, resolve));
  base = `http://127.0.0.1:${server.address().port}/api/templates`;
});

after(() => server.close());

const fetchSheet = async (url) => {
  const res = await fetch(url);
  const wb = await readXlsx(Buffer.from(await res.arrayBuffer()));
  return { res, rows: readSheetRows(firstWorksheet(wb)) };
};

for (const [name, file] of [
  ["student-list", "student-list-template.xlsx"],
  ["grades", "grades-import-template.xlsx"],
  ["attendance", "attendance-template.xlsx"],
]) {
  test(`/${name} returns an .xlsx file`, async () => {
    for (const url of [`${base}/${name}`, `${base}/${name}?format=xlsx`]) {
      const { res } = await fetchSheet(url);
      assert.equal(res.status, 200);
      assert.equal(res.headers.get("content-type"), XLSX_MIME_TYPE);
      assert.equal(res.headers.get("content-disposition"), `attachment; filename="${file}"`);
    }
  });

  test(`/${name} rejects non-xlsx formats with 400`, async () => {
    for (const format of ["csv", "CSV", "pdf"]) {
      const res = await fetch(`${base}/${name}?format=${format}`);
      assert.equal(res.status, 400);
      const body = await res.json();
      assert.equal(body.success, false);
      assert.match(body.message, /only available as \.xlsx/);
    }
  });
}

test("student-list template matches the styled bundled headers", async () => {
  const { rows } = await fetchSheet(`${base}/student-list`);
  assert.deepEqual(
    rows[0].map((c) => String(c).trim()),
    ["First Name", "Last Name", "Sex", "LRN Number", "Grade Level", "School Year"],
  );
});

test("grades template keeps the expected columns and sample rows", async () => {
  const { rows } = await fetchSheet(`${base}/grades`);
  assert.deepEqual(rows[0], ["Subject Title", "LRN Number", "Q1", "Q2", "Q3", "Q4"]);
  assert.equal(rows.length, 11);
  assert.deepEqual(rows[1], ["Filipino", "123456789021", 88, 90, 89, 91]);
  assert.deepEqual(rows[10], ["Mathematics", "123456789012", 88, 89, 90, 91]);
});

test("attendance template keeps the expected layout", async () => {
  const { rows } = await fetchSheet(`${base}/attendance`);
  assert.equal(rows.length, 33);
  assert.equal(rows[0][0], "LRN Number");
  assert.equal(rows[0][11], "TOTAL ABSENCES");
  assert.deepEqual(rows[1].slice(1, 11), ["Jun", "Jul", "Aug", "Sept", "Oct", "Nov", "Dec", "Jan", "Feb", "Mar"]);
  assert.equal(rows[2][0], "NUMBER OF SCHOOL DAYS");
  assert.ok(rows.slice(2).every((r) => r[11] === 0));
});
