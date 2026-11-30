export interface ImportFailure {
  /** Best identifier for the failed entry (identifier, input or row label). */
  input: string;
  /** Human-readable reason. */
  message: string;
  row?: number | string;
  sheet?: string;
  identifier?: string;
  field?: string;
}

export interface ImportSummaryData {
  replaced: number;
  added: number;
  unchanged: number;
  failed: number;
  totalProcessed: number;
  failures: ImportFailure[];
  /** Overall message returned by the backend, e.g. "Imported 28 of 30 rows: ...". */
  message?: string;
  warnings?: string[];
}

export interface ImportSummaryResponse {
  success?: boolean;
  message?: string;
  summary?: Partial<ImportSummaryData> & { total?: number };
  failures?: unknown;
  warnings?: unknown;
  data?: unknown;
}

export const emptyImportSummary: ImportSummaryData = {
  replaced: 0,
  added: 0,
  unchanged: 0,
  failed: 0,
  totalProcessed: 0,
  failures: [],
};

const toRecord = (value: unknown): Record<string, unknown> | null => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return null;
  }

  return value as Record<string, unknown>;
};

const toCount = (value: unknown) => {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value;
  }

  if (typeof value === 'string') {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : 0;
  }

  return 0;
};

const toText = (value: unknown): string | undefined => {
  if (typeof value === 'string') {
    const trimmed = value.trim();
    return trimmed ? trimmed : undefined;
  }
  if (typeof value === 'number' && Number.isFinite(value)) {
    return String(value);
  }
  return undefined;
};

const normalizeFailures = (value: unknown): ImportFailure[] => {
  if (!Array.isArray(value)) {
    return [];
  }

  return value
    .map((item): ImportFailure | null => {
      if (typeof item === 'string') {
        return { input: item, message: 'Import failed.' };
      }

      const record = toRecord(item);
      if (!record) return null;

      const row = toText(record.row);
      const sheet = toText(record.sheet);
      const identifier = toText(record.identifier);
      const field = toText(record.field);

      const input = identifier ?? toText(record.input) ?? (row ? `Row ${row}` : 'Unknown entry');
      const message =
        toText(record.reason) ?? toText(record.message) ?? toText(record.error) ?? 'Import failed.';

      return { input, message, row, sheet, identifier, field };
    })
    .filter((item): item is ImportFailure => item !== null);
};

const normalizeWarnings = (value: unknown): string[] => {
  if (!Array.isArray(value)) {
    return [];
  }
  return value
    .map((item) => toText(item))
    .filter((item): item is string => item !== undefined);
};

/**
 * Formats a failure as "Row 9, Q2 column (Math, LRN 123): reason" so the row, the
 * affected field and the entry are named before the explanation. Falls back to
 * "input: reason" for older failure shapes without structured fields.
 */
export const formatImportFailure = (failure: ImportFailure): string => {
  const where: string[] = [];
  if (failure.row !== undefined) {
    where.push(/^\d+$/.test(String(failure.row)) ? `Row ${failure.row}` : String(failure.row));
  }
  if (failure.field) where.push(`${failure.field} column`);

  const context: string[] = [];
  if (failure.sheet) context.push(failure.sheet);
  if (failure.identifier) context.push(failure.identifier);
  else if (failure.row === undefined && failure.input) context.push(failure.input);

  if (where.length === 0 && context.length === 0) return failure.message;

  const location = where.join(', ');
  const entry = context.length > 0 ? ` (${context.join(', ')})` : '';
  return `${location}${entry}: ${failure.message}`;
};

const COUNT_KEYS = ['replaced', 'added', 'unchanged', 'failed', 'total', 'totalProcessed'];

/**
 * Normalizes importer responses (current and older shapes). Returns null when
 * the response carries no recognizable summary information.
 */
export const resolveImportSummary = (response: unknown): ImportSummaryData | null => {
  const topLevel = toRecord(response);
  if (!topLevel) return null;

  const dataRecord = toRecord(topLevel.data);
  const summaryRecord =
    toRecord(topLevel.summary) ??
    toRecord(dataRecord?.summary) ??
    dataRecord ??
    topLevel;

  const failuresSource =
    (Array.isArray(summaryRecord.failures) ? summaryRecord.failures : undefined) ??
    (Array.isArray(topLevel.failures) ? topLevel.failures : undefined) ??
    (Array.isArray(dataRecord?.failures) ? dataRecord?.failures : undefined);
  const warningsSource =
    topLevel.warnings ?? summaryRecord.warnings ?? dataRecord?.warnings;

  const recognized =
    COUNT_KEYS.some((key) => key in summaryRecord) || failuresSource !== undefined;
  if (!recognized) return null;

  const failures = normalizeFailures(failuresSource);
  const resolved: ImportSummaryData = {
    replaced: toCount(summaryRecord.replaced),
    added: toCount(summaryRecord.added),
    unchanged: toCount(summaryRecord.unchanged),
    failed: toCount(summaryRecord.failed),
    totalProcessed: toCount(summaryRecord.totalProcessed) || toCount(summaryRecord.total),
    failures,
    message: toText(topLevel.message),
    warnings: normalizeWarnings(warningsSource),
  };

  if (!resolved.failed && failures.length > 0) {
    resolved.failed = failures.length;
  }

  if (!resolved.totalProcessed) {
    resolved.totalProcessed =
      resolved.replaced + resolved.added + resolved.unchanged + resolved.failed;
  }

  return resolved;
};

const MAX_ERROR_ROWS = 50;

/**
 * Builds the file-level import error text. When the backend sent per-row
 * failures, lists them (up to 50) as "intro First problems: a | b | c" so the
 * error modal shows one bullet per row instead of the server's 3-row sample.
 */
export const describeImportError = (error: unknown, fallback: string): string => {
  const message = error instanceof Error && error.message ? error.message : fallback;
  const failures = normalizeFailures((error as { failures?: unknown })?.failures);
  if (failures.length === 0) return message;

  const intro = message.split('First problems:')[0].trim();
  const shown = failures.slice(0, MAX_ERROR_ROWS).map(formatImportFailure);
  const more =
    failures.length > MAX_ERROR_ROWS ? [`...and ${failures.length - MAX_ERROR_ROWS} more row(s)`] : [];
  return `${intro} First problems: ${[...shown, ...more].join(' | ')}`;
};
