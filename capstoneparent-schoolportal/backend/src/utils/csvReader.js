const XLSX = require("xlsx");

// SheetJS guesses a legacy codepage for CSV buffers, which garbles ñ/Ñ and other
// non-ASCII letters saved as UTF-8. Decode here: UTF-8 first (BOM stripped),
// falling back to Windows-1252 for CSVs saved by older Excel versions.
const decodeCsvBuffer = (buffer) => {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(buffer).replace(/^﻿/, "");
  } catch {
    return new TextDecoder("windows-1252").decode(buffer);
  }
};

const readCsvWorkbook = (buffer) =>
  XLSX.read(decodeCsvBuffer(buffer), { type: "string", raw: true });

module.exports = { readCsvWorkbook };
