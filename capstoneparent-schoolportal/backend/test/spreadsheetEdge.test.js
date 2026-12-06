const test = require("node:test");
const assert = require("node:assert/strict");
const ExcelJS = require("exceljs");
const { readXlsx, firstWorksheet, readSheetRows, writeXlsx } = require("../src/utils/spreadsheet");

const rowsOf = async (buffer) => readSheetRows(firstWorksheet(await readXlsx(buffer)));

test("corrupt and truncated .xlsx files are rejected", async () => {
  const good = await writeXlsx([["a", [["x"]]]]);
  await assert.rejects(readXlsx(good.subarray(0, 100)), /corrupt/);
  await assert.rejects(readXlsx(Buffer.concat([Buffer.from([0x50, 0x4b, 3, 4]), Buffer.alloc(200)])), /corrupt/);
  await assert.rejects(readXlsx(Buffer.from("a,b\n1,2")), /not a valid \.xlsx/);
});

test("empty sheet reads as no rows; ragged and blank rows keep positions", async () => {
  assert.deepEqual(await rowsOf(await writeXlsx([["a", []]])), []);
  assert.deepEqual(await rowsOf(await writeXlsx([["a", [["h1"], [], ["v", "", "extra"]]]])), [
    ["h1", "", ""],
    ["", "", ""],
    ["v", "", "extra"],
  ]);
});

test("formula, rich text, hyperlink, error and date cells read as plain values", async () => {
  const workbook = new ExcelJS.Workbook();
  workbook.addWorksheet("a").addRow([
    { formula: "1+1", result: 2 },
    { formula: "A1" },
    { richText: [{ text: "Ju" }, { text: "an" }] },
    { text: "mail", hyperlink: "mailto:a@example.com" },
    { error: "#N/A" },
    new Date(Date.UTC(2026, 0, 1)),
    "end",
  ]);
  const [row] = await rowsOf(Buffer.from(await workbook.xlsx.writeBuffer()));
  assert.deepEqual(row, [2, "", "Juan", "mail", "", 46023, "end"]);
});

test("10,000 rows round-trip", async () => {
  const rows = Array.from({ length: 10000 }, (_, i) => [String(100000000000 + i), "Name"]);
  const read = await rowsOf(await writeXlsx([["a", rows]]));
  assert.equal(read.length, 10000);
  assert.equal(read[9999][0], "100000009999");
});
