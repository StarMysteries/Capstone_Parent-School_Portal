const { test } = require("node:test");
const assert = require("node:assert/strict");

// Stub the database-backed modules so templates can be generated and parsed back.
const stub = (modulePath, exports) => {
  const id = require.resolve(modulePath);
  require.cache[id] = { id, filename: id, loaded: true, exports };
};

const students = [{ lrn_number: "012345678901", fname: "Ana", lname: "Peña", sex: "F" }];
let imported;
const capture = async (_id, rows) => {
  imported = rows;
  return { counts: { added: 0, replaced: 0, unchanged: rows.length }, failures: [], warnings: [] };
};

stub("../src/utils/supabaseStorage", {});
stub("../src/services/classes.service", {
  getSubjectTemplateData: async () => ({ subjectName: "Filipino", students }),
  getClassTemplateData: async () => ({ subjects: ["Filipino"], students }),
  authorizeSubjectImport: async () => {},
  authorizeClassGradeImport: async () => {},
  importGrades: capture,
  importClassGrades: capture,
  importAttendance: async (rows, id) => capture(id, rows),
});
const controller = require("../src/controllers/classes.controller");

const call = async (handler, req) => {
  const res = {
    status() { return this; },
    json(body) { this.body = body; return this; },
  };
  await controller[handler](req, res, (error) => { throw error; });
  return res.body;
};

const roundTrip = async (download, query, upload) => {
  const { data } = await call(download, { query });
  const [, base64] = data.downloadUrl.split("base64,");
  imported = undefined;
  const body = await call(upload, {
    params: { id: "1" },
    file: { originalname: data.fileName, buffer: Buffer.from(base64, "base64") },
  });
  assert.equal(body.success, true, body.message);
  return imported;
};

const expected = { lrn: "012345678901", name: "Peña, Ana", sex: "Female" };
const pick = ({ lrn, name, sex }) => ({ lrn, name, sex });

for (const format of ["xlsx", "csv"]) {
  test(`subject teacher ${format} template round-trips, ignoring Gender as a subject`, async () => {
    const [row] = await roundTrip("downloadSubjectGradeSheetTemplate", { srecord_id: "1", format }, "importSubjectGrades");
    assert.deepEqual(pick(row), expected);
    assert.equal(row.subject_title, "Filipino");
  });
}

test("adviser CSV templates are routed by their headers", async () => {
  const { data } = await call("downloadGradeSheetTemplate", { query: { clist_id: "1", format: "csv" } });
  const text = Buffer.from(data.downloadUrl.split("base64,")[1], "base64").toString("utf8");
  const filled = `${text.trimEnd().replace(/,+$/gm, "")},88,89,90,91`;
  const body = await call("importClassWorkbook", {
    params: { id: "1" },
    file: { originalname: "grades.csv", buffer: Buffer.from(filled) },
  });
  assert.equal(body.success, true, body.message);
  assert.deepEqual(pick(imported[0]), expected);
  assert.equal(imported[0].subject_title, "Filipino");

  const rows = await roundTrip("downloadAttendanceTemplate", { clist_id: "1", format: "csv" }, "importAttendance");
  assert.deepEqual(pick(rows[0]), expected);
});
