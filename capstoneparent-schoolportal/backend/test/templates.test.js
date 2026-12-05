const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const http = require("node:http");
const express = require("express");
const XLSX = require("xlsx");

// Stub auth so the route can be exercised without a database or token.
const authPath = require.resolve("../src/middlewares/auth");
require.cache[authPath] = {
  id: authPath,
  filename: authPath,
  loaded: true,
  exports: { authenticate: (req, res, next) => next(), authorize: () => (req, res, next) => next() },
};

const XLSX_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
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
  const wb = XLSX.read(Buffer.from(await res.arrayBuffer()), { type: "buffer" });
  return { res, rows: XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, defval: "" }) };
};

for (const [name, file] of [["grades", "grades-import-template.xlsx"], ["attendance", "attendance-template.xlsx"]]) {
  test(`/${name} returns an .xlsx file`, async () => {
    for (const url of [`${base}/${name}`, `${base}/${name}?format=xlsx`]) {
      const { res } = await fetchSheet(url);
      assert.equal(res.status, 200);
      assert.equal(res.headers.get("content-type"), XLSX_TYPE);
      assert.equal(res.headers.get("content-disposition"), `attachment; filename="${file}"`);
    }
  });

  test(`/${name}?format=csv returns a CSV file`, async () => {
    for (const format of ["csv", "CSV"]) {
      const res = await fetch(`${base}/${name}?format=${format}`);
      assert.equal(res.status, 200);
      assert.match(res.headers.get("content-type"), /^text\/csv/);
      assert.match(res.headers.get("content-disposition"), /\.csv"$/);
      assert.match(await res.text(), /LRN Number/);
    }
  });

  test(`/${name} rejects other formats with 400`, async () => {
    const res = await fetch(`${base}/${name}?format=pdf`);
    assert.equal(res.status, 400);
    assert.equal((await res.json()).success, false);
  });
}

test("grades template keeps the former CSV columns and rows", async () => {
  const { rows } = await fetchSheet(`${base}/grades`);
  assert.deepEqual(rows[0], ["Subject Title", "LRN Number", "Q1", "Q2", "Q3", "Q4"]);
  assert.equal(rows.length, 11);
  assert.deepEqual(rows[1], ["Filipino", "123456789021", 88, 90, 89, 91]);
  assert.deepEqual(rows[10], ["Mathematics", "123456789012", 88, 89, 90, 91]);
});

test("attendance template keeps the former CSV layout", async () => {
  const { rows } = await fetchSheet(`${base}/attendance`);
  assert.equal(rows.length, 33);
  assert.equal(rows[0][0], "LRN Number");
  assert.equal(rows[0][11], "TOTAL ABSENCES");
  assert.deepEqual(rows[1].slice(1, 11), ["Jun", "Jul", "Aug", "Sept", "Oct", "Nov", "Dec", "Jan", "Feb", "Mar"]);
  assert.equal(rows[2][0], "NUMBER OF SCHOOL DAYS");
  assert.ok(rows.slice(2).every((r) => r[11] === 0));
});
