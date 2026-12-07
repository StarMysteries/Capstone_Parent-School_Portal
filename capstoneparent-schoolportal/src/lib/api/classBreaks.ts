import { apiFetch, bearerHeaders } from "@/lib/api/base";
import type { ClassBreak } from "@/lib/subjectSchedule";

/** Recess and lunch of a class; times are normalised to "HH:MM". */
export const getClassBreaks = async (classId: number): Promise<ClassBreak[]> => {
  const res = await apiFetch<{ data: { breaks: ClassBreak[] } }>(`/classes/${classId}/schedule`, {
    headers: bearerHeaders(),
    skipErrorFeedback: true,
  });
  return res.data.breaks.map((b) => ({ ...b, time_start: b.time_start.slice(0, 5), time_end: b.time_end.slice(0, 5) }));
};
