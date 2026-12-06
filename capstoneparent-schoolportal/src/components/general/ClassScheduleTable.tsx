import {
  DAYS,
  DAY_NAMES,
  compareBySchedule,
  formatSchedule,
  formatTime,
  hasSchedule,
  type SubjectSchedule,
} from "@/lib/subjectSchedule";

export interface ScheduledSubject extends SubjectSchedule {
  srecord_id: number;
  subject_name: string;
  teacher?: { fname: string; lname: string } | null;
}

/**
 * Weekly timetable: one row per time slot, one column per weekday, subjects in the cells
 * they meet. Subjects without a complete schedule are listed underneath.
 */
export const ClassScheduleTable = ({ subjects }: { subjects: ScheduledSubject[] }) => {
  const scheduled = subjects.filter(hasSchedule);
  const unscheduled = subjects
    .filter((s) => !hasSchedule(s))
    .sort((a, b) => a.subject_name.localeCompare(b.subject_name));

  const slots = [...new Map(scheduled.map((s) => [`${s.time_start}-${s.time_end}`, s])).values()]
    .sort((a, b) => compareBySchedule({ ...a, name: "" }, { ...b, name: "" }))
    .map((s) => ({ start: s.time_start!, end: s.time_end! }));

  if (subjects.length === 0) {
    return <p className="py-10 text-center italic text-gray-500">This class has no subjects yet.</p>;
  }

  return (
    <div className="space-y-4">
      {scheduled.length > 0 ? (
        <div className="overflow-hidden rounded-lg border border-gray-200 bg-white">
          <table className="w-full table-fixed text-sm">
            <thead className="bg-gray-100">
              <tr>
                <th className="w-28 px-3 py-2 text-left font-bold uppercase tracking-wider text-gray-900">Time</th>
                {DAYS.map((day) => (
                  <th
                    key={day}
                    title={DAY_NAMES[day]}
                    className="px-2 py-2 text-center font-bold uppercase tracking-wider text-gray-900"
                  >
                    {day}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {slots.map((slot) => (
                <tr key={`${slot.start}-${slot.end}`} className="border-t border-gray-200">
                  <td className="whitespace-nowrap px-3 py-2 font-semibold text-gray-900">
                    {formatTime(slot.start)}-{formatTime(slot.end)}
                  </td>
                  {DAYS.map((day) => {
                    const here = scheduled.filter(
                      (s) => s.time_start === slot.start && s.time_end === slot.end && s.days.includes(day),
                    );
                    return (
                      <td key={day} className="px-1 py-1.5 text-center align-top">
                        {here.map((s) => (
                          <div
                            key={s.srecord_id}
                            className="break-words rounded-md bg-green-50 px-1.5 py-1 font-medium text-gray-900"
                            title={formatSchedule(s)}
                          >
                            {s.subject_name}
                            {s.teacher ? (
                              <span className="block text-xs font-normal text-gray-500">
                                {s.teacher.fname} {s.teacher.lname}
                              </span>
                            ) : null}
                          </div>
                        ))}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="py-6 text-center italic text-gray-500">No subject has a schedule yet.</p>
      )}

      {unscheduled.length > 0 && (
        <div className="rounded-lg border border-dashed border-gray-300 bg-white/60 px-4 py-3">
          <p className="mb-1 text-sm font-semibold text-gray-700">Schedule not set yet</p>
          <p className="text-sm text-gray-600">{unscheduled.map((s) => s.subject_name).join(", ")}</p>
        </div>
      )}
    </div>
  );
};
