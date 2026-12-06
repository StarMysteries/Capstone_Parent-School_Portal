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

module.exports = {
  DAY_ORDER,
  TIME_PATTERN,
  toDbTime,
  fromDbTime,
  parseSchedule,
  schedulesOverlap,
  withSchedule,
};
