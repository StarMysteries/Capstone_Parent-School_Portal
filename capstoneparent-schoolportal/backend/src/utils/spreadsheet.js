/**
 * The one place that reads and writes .xlsx workbooks (ExcelJS).
 *
 * Reading returns rows in the shape the importers were written for: an array of
 * rows, each an array of cell values (string, number or boolean, "" for empty),
 * row 1 of the sheet at index 0 and column A at index 0.
 */
const zlib = require("zlib");
const ExcelJS = require("exceljs");
const { ImportError } = require("./importResult");

const XLSX_MIME_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

// Limits for uploaded workbooks. The 5 MB upload cap is enforced by multer.
const MAX_UNZIPPED_BYTES = 50 * 1024 * 1024;
const MAX_ROWS = 20000;
const MAX_COLUMNS = 256;

const NOT_XLSX_MESSAGE =
  "The file is not a valid .xlsx workbook. It may be a renamed .csv, .xls or text file. Open it in Excel, save it as Excel Workbook (.xlsx) and upload it again.";
const CORRUPT_MESSAGE =
  "The file is corrupt or not a valid .xlsx file. Open it in Excel, save it as Excel Workbook (.xlsx) and upload it again.";
const OLE_MESSAGE =
  "This file is password protected or saved in the old Excel 97-2003 (.xls) format. Remove the password, save it as Excel Workbook (.xlsx) and upload it again.";
const TOO_BIG_MESSAGE = `The workbook is too large to import (over ${MAX_UNZIPPED_BYTES / 1024 / 1024} MB when unpacked). Remove unused sheets, rows and images, then upload it again.`;

const ZIP_MAGIC = Buffer.from([0x50, 0x4b, 0x03, 0x04]);
// Encrypted (password-protected) .xlsx and legacy .xls files are OLE compound files.
const OLE_MAGIC = Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);

// Inflates every zip entry with a hard output cap, so a zip bomb (or an entry that
// lies about its size) is rejected before ExcelJS unpacks it in memory.
const checkZipSize = (buffer) => {
  const eocd = buffer.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  if (eocd === -1 || eocd + 22 > buffer.length) throw new ImportError(CORRUPT_MESSAGE);
  const entries = buffer.readUInt16LE(eocd + 10);
  let pos = buffer.readUInt32LE(eocd + 16);
  let budget = MAX_UNZIPPED_BYTES;

  for (let i = 0; i < entries; i += 1) {
    if (pos + 46 > buffer.length || buffer.readUInt32LE(pos) !== 0x02014b50) {
      throw new ImportError(CORRUPT_MESSAGE);
    }
    const flags = buffer.readUInt16LE(pos + 8);
    const method = buffer.readUInt16LE(pos + 10);
    const compressedSize = buffer.readUInt32LE(pos + 20);
    const local = buffer.readUInt32LE(pos + 42);
    pos += 46 + buffer.readUInt16LE(pos + 28) + buffer.readUInt16LE(pos + 30) + buffer.readUInt16LE(pos + 32);

    if (flags & 1) throw new ImportError(OLE_MESSAGE);
    if (local + 30 > buffer.length || buffer.readUInt32LE(local) !== 0x04034b50) {
      throw new ImportError(CORRUPT_MESSAGE);
    }
    const start = local + 30 + buffer.readUInt16LE(local + 26) + buffer.readUInt16LE(local + 28);
    if (start + compressedSize > buffer.length) throw new ImportError(CORRUPT_MESSAGE);
    const data = buffer.subarray(start, start + compressedSize);

    let size;
    if (method === 0) size = data.length;
    else if (method === 8) {
      try {
        size = zlib.inflateRawSync(data, { maxOutputLength: budget + 1 }).length;
      } catch (error) {
        throw new ImportError(error.code === "ERR_BUFFER_TOO_LARGE" ? TOO_BIG_MESSAGE : CORRUPT_MESSAGE);
      }
    } else throw new ImportError(CORRUPT_MESSAGE);
    budget -= size;
    if (budget < 0) throw new ImportError(TOO_BIG_MESSAGE);
  }
};

/** Loads an uploaded .xlsx buffer. Every rejection is an ImportError (HTTP 400). */
const readXlsx = async (buffer) => {
  if (!buffer?.length) throw new ImportError("The file is empty. Choose an .xlsx workbook and upload it again.");
  if (buffer.subarray(0, 8).equals(OLE_MAGIC)) throw new ImportError(OLE_MESSAGE);
  if (!buffer.subarray(0, 4).equals(ZIP_MAGIC)) throw new ImportError(NOT_XLSX_MESSAGE);
  checkZipSize(buffer);

  const workbook = new ExcelJS.Workbook();
  try {
    await workbook.xlsx.load(buffer);
  } catch {
    throw new ImportError(CORRUPT_MESSAGE);
  }
  return workbook;
};

// Hidden helper sheets (lookups in styled templates) are not the data sheet.
const firstWorksheet = (workbook) =>
  workbook.worksheets.find((sheet) => sheet.state === "visible") ?? workbook.worksheets[0];

// ExcelJS turns date-formatted numbers into UTC Dates; importers expect the
// stored serial number, as SheetJS returned it.
const toSerial = (date, date1904) => date.getTime() / 86400000 + 25569 - (date1904 ? 1462 : 0);

const toPlainValue = (value, date1904) => {
  if (value === null || value === undefined) return "";
  if (value instanceof Date) return toSerial(value, date1904);
  if (typeof value !== "object") return value;
  // A formula without a cached result (never calculated) reads as empty.
  if ("formula" in value || "sharedFormula" in value) return toPlainValue(value.result, date1904);
  if (Array.isArray(value.richText)) return value.richText.map((run) => run.text ?? "").join("");
  if ("hyperlink" in value) return toPlainValue(value.text, date1904);
  return ""; // error values (#N/A, #REF!, ...) read as empty, as before
};

/** Rows of a worksheet; blank rows are kept so row numbers in errors stay right. */
const readSheetRows = (worksheet) => {
  const date1904 = Boolean(worksheet.workbook?.properties?.date1904);
  let lastRow = 0;
  let width = 0;
  const filled = [];
  worksheet.eachRow((row, rowNumber) => {
    if (rowNumber > MAX_ROWS) {
      throw new ImportError(
        `Sheet "${worksheet.name}" has data below row ${MAX_ROWS.toLocaleString("en-US")}. Split the file or delete the extra rows, then upload it again.`,
      );
    }
    const cells = [];
    row.eachCell((cell, col) => {
      if (col > MAX_COLUMNS) {
        throw new ImportError(
          `Sheet "${worksheet.name}" has data beyond column ${MAX_COLUMNS}. Delete the extra columns, then upload it again.`,
        );
      }
      // Merged cells hold their value in the top-left cell only, as SheetJS read them.
      const value = cell.type === ExcelJS.ValueType.Merge ? "" : toPlainValue(cell.value, date1904);
      if (value !== "") cells.push([col, value]);
    });
    if (cells.length) {
      filled.push([rowNumber, cells]);
      lastRow = rowNumber;
      width = Math.max(width, cells[cells.length - 1][0]);
    }
  });

  const rows = Array.from({ length: lastRow }, () => Array(width).fill(""));
  for (const [rowNumber, cells] of filled) {
    for (const [col, value] of cells) rows[rowNumber - 1][col - 1] = value;
  }
  return rows;
};

/** sheets: [[sheetName, rows]]. Strings are always written as text, never as formulas. */
const writeXlsx = async (sheets) => {
  const workbook = new ExcelJS.Workbook();
  for (const [name, rows] of sheets) {
    const worksheet = workbook.addWorksheet(name);
    rows.forEach((row, r) =>
      row.forEach((value, c) => {
        if (value !== "" && value !== null && value !== undefined) worksheet.getCell(r + 1, c + 1).value = value;
      }),
    );
  }
  return Buffer.from(await workbook.xlsx.writeBuffer());
};


// Opens a trusted template (bundled or from our storage) for filling.
const loadTemplate = async (buffer) => {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer);
  return workbook;
};

// Template formulas carry no cached results, so Excel recalculates them on open.
const writeTemplate = async (workbook) => {
  workbook.calcProperties = { ...workbook.calcProperties, fullCalcOnLoad: true };
  return Buffer.from(await workbook.xlsx.writeBuffer());
};

/**
 * Writes rows into a worksheet from row `startRow` (1-based). Row `startRow` is the
 * style row: every later filled row copies its cell styles, height and per-cell data
 * validation. A value of undefined leaves the cell (and any formula in it) untouched;
 * "" or null clears it; any other ExcelJS value (including { formula }) is written.
 * Rows are written in place, never inserted, so content below the data area is
 * overwritten if rows run into it; conditional-format ranges are not extended.
 */
const fillRows = (worksheet, startRow, rows) => {
  const styleRow = worksheet.getRow(startRow);
  const width = Math.max(styleRow.cellCount, ...rows.map((row) => row.length));
  rows.forEach((values, i) => {
    const row = worksheet.getRow(startRow + i);
    // Rows the template already formats keep their own look; only bare rows copy the first data row.
    if (styleRow.height && !row.height) row.height = styleRow.height;
    for (let col = 1; col <= width; col += 1) {
      const cell = row.getCell(col);
      if (i > 0 && !(cell.style?.border || cell.style?.font || cell.style?.fill || cell.style?.alignment)) {
        const source = styleRow.getCell(col);
        cell.style = structuredClone(source.style ?? {});
        if (source.dataValidation && !cell.dataValidation) cell.dataValidation = structuredClone(source.dataValidation);
      }
      const value = values[col - 1];
      if (value !== undefined) cell.value = value === "" ? null : value;
    }
  });
};

/**
 * Fills one sheet of a styled template and returns the new .xlsx bytes. Keeps
 * styles, widths, heights, merges, data validation, conditional formatting,
 * frozen panes, images and formulas (within what ExcelJS round-trips).
 */
const fillTemplate = async (buffer, sheetName, startRow, rows) => {
  const workbook = await loadTemplate(buffer);
  const worksheet = workbook.getWorksheet(sheetName);
  if (!worksheet) throw new Error(`Template has no sheet named "${sheetName}"`);
  fillRows(worksheet, startRow, rows);
  return writeTemplate(workbook);
};

const toDataUrl = (buffer) => `data:${XLSX_MIME_TYPE};base64,${buffer.toString("base64")}`;

module.exports = {
  XLSX_MIME_TYPE,
  MAX_ROWS,
  MAX_COLUMNS,
  readXlsx,
  firstWorksheet,
  readSheetRows,
  writeXlsx,
  toDataUrl,
  loadTemplate,
  writeTemplate,
  fillRows,
  fillTemplate,
};
