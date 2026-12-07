const DAY_ORDER = ["M", "T", "W", "TH", "F", "S"];
const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;

const httpError = (status, message) => {
  const error = new Error(message);
  error.status = status;
  return error;
};

const toMinutes = (time) => {
  const [h, m] = time.split(":").map(Number);
  return h * 60 + m;
};

// Prisma `Time` columns come back as Date on 1970-01-01 in UTC; store and read them as UTC wall-clock.
const toDbTime = (time) => (time ? new Date(`1970-01-01T${time}:00.000Z`) : null);
const fromDbTime = (date) => (date ? date.toISOString().slice(11, 16) : null);

const sortDays = (days) => [...days].sort((a, b) => DAY_ORDER.indexOf(a) - DAY_ORDER.indexOf(b));

// Validates a schedule request and returns it normalised: { time_start, time_end, days }.
const parseSchedule = ({ time_start, time_end, days } = {}) => {
  if (!TIME_PATTERN.test(String(time_start ?? "")) || !TIME_PATTERN.test(String(time_end ?? ""))) {
    throw httpError(400, "Start time and end time are required (HH:MM)");
  }
  if (toMinutes(time_end) <= toMinutes(time_start)) {
    throw httpError(400, "End time must be later than start time");
  }
  if (!Array.isArray(days) || days.length === 0) {
    throw httpError(400, "Select at least one day");
  }
  if (days.some((d) => !DAY_ORDER.includes(d))) {
    throw httpError(400, "Days must be one of M, T, W, TH, F, S");
  }
  return { time_start, time_end, days: sortDays([...new Set(days)]) };
};

// True when two schedules meet on a shared day with overlapping times.
const schedulesOverlap = (a, b) =>
  a.days.some((d) => b.days.includes(d)) &&
  toMinutes(a.time_start) < toMinutes(b.time_end) &&
  toMinutes(b.time_start) < toMinutes(a.time_end);

// Adds API-friendly `time_start`/`time_end` ("HH:MM") and sorted `days` ("M".."S") to a subject record.
const withSchedule = (record) => {
  if (!record) return record;
  const { days, ...rest } = record;
  return {
    ...rest,
    time_start: fromDbTime(record.time_start),
    time_end: fromDbTime(record.time_end),
    days: sortDays((days ?? []).map((d) => d.days_of_week)),
  };
};

const BREAK_KINDS = ["RECESS", "LUNCH"];
const BREAK_DAYS = ["M", "T", "W", "TH", "F"];

// Validates a break list ([{kind,time_start,time_end}]); breaks run Monday-Friday and may not overlap each other.
const parseBreaks = (breaks) => {
  if (!Array.isArray(breaks)) throw httpError(400, "Breaks must be a list");
  const parsed = breaks.map((b) => {
    if (!BREAK_KINDS.includes(b?.kind)) throw httpError(400, "Break must be RECESS or LUNCH");
    const label = b.kind === "RECESS" ? "Recess" : "Lunch";
    if (!TIME_PATTERN.test(String(b.time_start ?? "")) || !TIME_PATTERN.test(String(b.time_end ?? ""))) {
      throw httpError(400, `${label} start time and end time are required (HH:MM)`);
    }
    if (toMinutes(b.time_end) <= toMinutes(b.time_start)) {
      throw httpError(400, `${label} end time must be later than start time`);
    }
    return { kind: b.kind, time_start: b.time_start, time_end: b.time_end };
  });
  if (new Set(parsed.map((b) => b.kind)).size !== parsed.length) {
    throw httpError(400, "Each break kind can only be set once");
  }
  if (parsed.length === 2 && schedulesOverlap(breakSchedule(parsed[0]), breakSchedule(parsed[1]))) {
    throw httpError(400, "Recess and lunch cannot overlap");
  }
  return parsed;
};

// A break as a schedule so it can be compared with subject schedules.
function breakSchedule(b) {
  return { time_start: b.time_start, time_end: b.time_end, days: BREAK_DAYS };
}

// Same-school-year teachers whose other subjects clash with `schedule`.
// entries: [{ srecord_id, teacher_id, subject_name, class_label, syear_start, syear_end, time_start, time_end, days }]
// Returns { [teacher_id]: { class_label, subject_name, time_start, time_end, days } } (first clash per teacher).
const teacherConflictMap = (schedule, year, entries, excludeSrecordId) => {
  const result = {};
  for (const e of entries) {
    if (e.srecord_id === excludeSrecordId || result[e.teacher_id]) continue;
    if (e.syear_start !== year.syear_start || e.syear_end !== year.syear_end) continue;
    if (!e.time_start || !e.time_end || !e.days?.length) continue;
    if (schedulesOverlap(schedule, e)) {
      const { class_label, subject_name, time_start, time_end, days } = e;
      result[e.teacher_id] = { class_label, subject_name, time_start, time_end, days };
    }
  }
  return result;
};

module.exports = {
  BREAK_KINDS,
  BREAK_DAYS,
  parseBreaks,
  breakSchedule,
  teacherConflictMap,
  DAY_ORDER,
  TIME_PATTERN,
  toDbTime,
  fromDbTime,
  parseSchedule,
  schedulesOverlap,
  withSchedule,
};
