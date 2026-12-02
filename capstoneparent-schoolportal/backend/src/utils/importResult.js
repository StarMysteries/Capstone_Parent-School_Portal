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
    .map(
      (f) =>
        `Row ${f.row}${f.sheet ? ` (${f.sheet})` : ""}${f.field ? `, ${f.field} column` : ""}: ${f.reason}`,
    )
    .join(" | ");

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
    `None of the ${failures.length} row(s) could be imported. First problems: ${describeFirstFailures(failures)}. Fix these rows in your file and upload it again.`,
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

const NAME_PATTERN = /^[\p{L}][\p{L}\s.'-]*$/u;
const YEAR_PATTERN = /^\d{4}$/;
const MIN_SCHOOL_YEAR = 2000;
const MAX_SCHOOL_YEAR = 2100;

/**
 * Validates the name, sex and school-year cells of one student row.
 * Returns { error: { field, reason } } or the normalised { sex, syear_start, syear_end }.
 * `defaults` supplies years when the cells are blank (class import); without
 * defaults the years are required (admin import).
 */
const validateStudentFields = ({ fname, lname, sex, syear_start, syear_end }, defaults = {}) => {
  const fieldError = (field, reason) => ({ error: { field, reason } });

  for (const [label, value] of [["First Name", fname], ["Last Name", lname]]) {
    if (!NAME_PATTERN.test(value)) {
      return fieldError(
        label,
        `${label} "${value}" can only contain letters, spaces, hyphens, apostrophes and periods (no numbers or symbols).`,
      );
    }
  }

  const rawSex = String(sex ?? "").trim();
  if (!rawSex) return fieldError("Sex", "Sex is required. Enter Male or Female (or M or F).");
  const normalizedSex = parseSex(rawSex);
  if (!normalizedSex) {
    return fieldError("Sex", `Sex must be Male, Female, M or F (found "${rawSex}").`);
  }

  const years = {};
  for (const [label, key, raw, fallback, example] of [
    ["School Year Start", "syear_start", syear_start, defaults.syear_start, "2025"],
    ["School Year End", "syear_end", syear_end, defaults.syear_end, "2026"],
  ]) {
    const trimmed = String(raw ?? "").trim();
    if (!trimmed && fallback === undefined) {
      return fieldError(label, `${label} is required. Enter a 4-digit year such as ${example}.`);
    }
    const value = trimmed ? Number(trimmed) : fallback;
    const isValidYear =
      (trimmed ? YEAR_PATTERN.test(trimmed) : true) &&
      Number.isInteger(value) &&
      value >= MIN_SCHOOL_YEAR &&
      value <= MAX_SCHOOL_YEAR;
    if (!isValidYear) {
      return fieldError(
        label,
        `${label} must be a valid 4-digit year such as ${example} (found "${trimmed}").`,
      );
    }
    years[key] = value;
  }

  if (years.syear_end !== years.syear_start + 1) {
    return fieldError(
      "School Year End",
      `School Year End must be 1 year after School Year Start (Start ${years.syear_start} needs End ${years.syear_start + 1}, found ${years.syear_end}).`,
    );
  }

  return { sex: normalizedSex, ...years };
};

const describeMissingColumns = (missing, expected) =>
  `Missing required column(s): ${missing.join(", ")}. The header row must contain: ${expected.join(", ")}. Add the missing header(s) and upload the file again.`;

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
  validateStudentFields,
  LRN_PATTERN,
};
