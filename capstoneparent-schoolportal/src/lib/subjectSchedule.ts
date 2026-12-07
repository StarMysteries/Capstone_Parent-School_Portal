export const DAYS = ["M", "T", "W", "TH", "F", "S"] as const;
export type DayCode = (typeof DAYS)[number];

export const DAY_NAMES: Record<DayCode, string> = {
  M: "Monday",
  T: "Tuesday",
  W: "Wednesday",
  TH: "Thursday",
  F: "Friday",
  S: "Saturday",
};

/** The scheduling part of a subject record, as the API returns it. */
export interface SubjectSchedule {
  time_start: string | null;
  time_end: string | null;
  days: DayCode[];
}

export const hasSchedule = (s: SubjectSchedule) =>
  Boolean(s.time_start && s.time_end && s.days.length > 0);

const toMinutes = (time: string) => {
  const [h, m] = time.split(":").map(Number);
  return h * 60 + m;
};

/** "08:00" -> "8:00", "12:45" -> "12:45" */
export const formatTime = (time: string) => `${Number(time.slice(0, 2))}:${time.slice(3, 5)}`;

/** "8:00-8:45 MW", or "Not set" when the subject has no complete schedule. */
export const formatSchedule = (s: SubjectSchedule) =>
  hasSchedule(s)
    ? `${formatTime(s.time_start!)}-${formatTime(s.time_end!)} ${s.days.join("")}`
    : "Not set";

/**
 * Scheduled subjects first, earliest start time first (then end time, then days);
 * subjects without a schedule follow, alphabetically. Ties fall back to the name.
 */
export const compareBySchedule = (
  a: SubjectSchedule & { name: string },
  b: SubjectSchedule & { name: string },
) => {
  const aSet = hasSchedule(a);
  const bSet = hasSchedule(b);
  if (aSet !== bSet) return aSet ? -1 : 1;
  if (aSet && bSet) {
    const byTime =
      toMinutes(a.time_start!) - toMinutes(b.time_start!) ||
      toMinutes(a.time_end!) - toMinutes(b.time_end!) ||
      DAYS.indexOf(a.days[0]) - DAYS.indexOf(b.days[0]);
    if (byTime) return byTime;
  }
  return a.name.localeCompare(b.name);
};

/** True when two schedules share a weekday and their time ranges intersect (touching ends do not clash). */
export const schedulesOverlap = (
  a: { time_start: string; time_end: string; days: DayCode[] },
  b: { time_start: string; time_end: string; days: DayCode[] },
) =>
  a.days.some((d) => b.days.includes(d)) &&
  toMinutes(a.time_start) < toMinutes(b.time_end) &&
  toMinutes(b.time_start) < toMinutes(a.time_end);

export type BreakKind = "RECESS" | "LUNCH";

export interface ClassBreak {
  kind: BreakKind;
  time_start: string;
  time_end: string;
}

export const BREAK_KINDS: BreakKind[] = ["RECESS", "LUNCH"];
export const BREAK_LABELS: Record<BreakKind, string> = { RECESS: "Recess", LUNCH: "Lunch" };
/** Breaks apply to every school day. */
export const BREAK_DAYS: DayCode[] = ["M", "T", "W", "TH", "F"];

/** A break as a schedule, so it can be compared with subjects through schedulesOverlap. */
export const breakAsSchedule = (b: { time_start: string; time_end: string }) => ({
  time_start: b.time_start,
  time_end: b.time_end,
  days: BREAK_DAYS,
});
