/**
 * Shared helpers that give every importer the same response contract.
 *
 * Success (HTTP 200):
 *   { success: true, message, summary: { total, added, replaced, unchanged, failed, ... },
 *     failures: [{ row, sheet?, identifier, field?, reason }], warnings: [String], ...extra }
 *
 * File-level error (HTTP 400/403/404):
 *   { success: false, message, failures?, warnings? }
 */

class ImportError extends Error {
  constructor(message, status = 400, details = {}) {
    super(message);
    this.name = "ImportError";
    this.status = status;
    this.failures = details.failures ?? [];
    this.warnings = details.warnings ?? [];
  }
}

const createFailure = ({ row, sheet, identifier, field, reason }) => {
  const failure = {
    row: Number(row) || 0,
    identifier: String(identifier ?? "").trim() || "(blank)",
    reason: String(reason),
  };
  if (sheet) failure.sheet = sheet;
  if (field) failure.field = field;
  return failure;
};

const sortFailures = (failures) =>
  [...failures].sort(
    (a, b) =>
      String(a.sheet ?? "").localeCompare(String(b.sheet ?? "")) || a.row - b.row,
  );

const buildImportMessage = ({ total, added, replaced, unchanged, failed }) => {
  const imported = added + replaced + unchanged;
  const parts = [`${replaced} updated`, `${added} added`];
  if (unchanged > 0) parts.push(`${unchanged} unchanged`);
  parts.push(`${failed} failed`);
  return `Imported ${imported} of ${total} rows: ${parts.join(", ")}`;
};

/**
 * Builds the summary counts. `failures` also appears inside the summary in the
 * `{ input, message }` shape the existing frontend reads.
 */
const buildImportSummary = ({ added = 0, replaced = 0, unchanged = 0, failures = [] }) => {
  const failed = failures.length;
  const total = added + replaced + unchanged + failed;
  return {
    total,
    added,
    replaced,
    unchanged,
    failed,
    totalProcessed: total,
    failures: failures.map((failure) => ({
      input: failure.sheet
        ? `${failure.sheet} row ${failure.row}: ${failure.identifier}`
        : `Row ${failure.row}: ${failure.identifier}`,
      message: failure.reason,
    })),
  };
};

const buildImportBody = ({ counts, failures = [], warnings = [], extra = {} }) => {
  const sortedFailures = sortFailures(failures);
  const summary = buildImportSummary({ ...counts, failures: sortedFailures });
  return {
    success: true,
    message: buildImportMessage(summary),
    summary,
    failures: sortedFailures,
    warnings: [...new Set(warnings)],
    ...extra,
  };
};

const describeFirstFailures = (failures, limit = 3) =>
  sortFailures(failures)
    .slice(0, limit)
    .map((f) => `row ${f.row}${f.sheet ? ` (${f.sheet})` : ""}: ${f.reason}`)
    .join("; ");

/** Throws when nothing in the file could be imported. */
const assertSomethingImportable = ({ added, replaced, unchanged }, failures, warnings = []) => {
  if (added + replaced + unchanged > 0) return;
  if (failures.length === 0) {
    throw new ImportError(
      "The file has no data rows to import. Fill in at least one row below the header and upload it again.",
      400,
      { warnings },
    );
  }
  throw new ImportError(
    `No valid rows to import: all ${failures.length} row(s) failed. First issues - ${describeFirstFailures(failures)}. Fix these rows and upload the file again.`,
    400,
    { failures: sortFailures(failures), warnings },
  );
};

/**
 * Sends the error response for an ImportError.
 * Returns true when the error was handled.
 */
const sendImportError = (error, res) => {
  if (!(error instanceof ImportError)) return false;
  const body = { success: false, message: error.message };
  if (error.failures.length > 0) body.failures = error.failures;
  if (error.warnings.length > 0) body.warnings = error.warnings;
  res.status(error.status).json(body);
  return true;
};

const fileError = (res, message, status = 400) =>
  res.status(status).json({ success: false, message });

const LRN_PATTERN = /^\d{12}$/;

/** Returns "M", "F" or null when the value is blank or unrecognised. */
const parseSex = (value) => {
  const normalized = String(value ?? "").trim().toLowerCase();
  if (["m", "male"].includes(normalized)) return "M";
  if (["f", "female"].includes(normalized)) return "F";
  return null;
};

const describeMissingColumns = (missing, expected) =>
  `Missing required column(s): ${missing.join(", ")}. Expected columns: ${expected.join(", ")}. Add the missing column header(s) to the first row and upload the file again.`;

module.exports = {
  ImportError,
  createFailure,
  buildImportBody,
  buildImportSummary,
  assertSomethingImportable,
  sendImportError,
  fileError,
  parseSex,
  describeMissingColumns,
  LRN_PATTERN,
};
