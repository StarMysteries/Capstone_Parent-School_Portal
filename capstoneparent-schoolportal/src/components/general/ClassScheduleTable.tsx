import {
  BREAK_LABELS,
  DAYS,
  DAY_NAMES,
  formatSchedule,
  formatTime,
  hasSchedule,
  type ClassBreak,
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
/** Phone layout: one card per weekday listing its classes in time order, with recess/lunch (Monday to Friday). */
const ScheduleAgenda = ({ scheduled, breaks }: { scheduled: ScheduledSubject[]; breaks: ClassBreak[] }) => {
  const days = DAYS.map((day) => ({
    day,
    items: [
      ...scheduled
        .filter((s) => s.days.includes(day))
        .map((s) => ({ key: `s-${s.srecord_id}`, start: s.time_start!, end: s.time_end!, label: s.subject_name, teacher: s.teacher, kind: null as ClassBreak["kind"] | null })),
      ...(day === "S"
        ? []
        : breaks.map((b) => ({ key: `b-${b.kind}`, start: b.time_start, end: b.time_end, label: BREAK_LABELS[b.kind], teacher: null, kind: b.kind as ClassBreak["kind"] | null }))),
    ].sort((a, b) => a.start.localeCompare(b.start) || a.end.localeCompare(b.end)),
  })).filter((d) => d.items.some((i) => !i.kind));

  return (
    <ol className="space-y-3 md:hidden" aria-label="Weekly schedule by day">
      {days.map(({ day, items }) => (
        <li key={day} className="overflow-hidden rounded-lg border border-gray-200 bg-white">
          <h3 className="bg-gray-100 px-3 py-2 text-sm font-bold uppercase tracking-wider text-gray-900">{DAY_NAMES[day]}</h3>
          <ul className="divide-y divide-gray-200">
            {items.map((item) => (
              <li
                key={item.key}
                className={`flex items-start gap-3 px-3 py-2.5 ${item.kind ? "bg-amber-100 text-amber-900" : "text-gray-900"}`}
              >
                <span className="w-24 shrink-0 whitespace-nowrap text-sm font-semibold">
                  {formatTime(item.start)}-{formatTime(item.end)}
                </span>
                <span className={`min-w-0 break-words ${item.kind ? "font-bold uppercase tracking-wider" : "font-medium"}`}>
                  {item.label}
                  {item.teacher ? (
                    <span className="block text-sm font-normal text-gray-600">
                      {item.teacher.fname} {item.teacher.lname}
                    </span>
                  ) : null}
                </span>
              </li>
            ))}
          </ul>
        </li>
      ))}
    </ol>
  );
};

export const ClassScheduleTable = ({
  subjects,
  breaks = [],
  mobileAgenda = false,
}: {
  subjects: ScheduledSubject[];
  /** Recess/lunch, shown as shaded rows across Monday to Friday. */
  breaks?: ClassBreak[];
  /** Below the md breakpoint, show a day-by-day list instead of the weekly table (opt-in; the table is unchanged elsewhere). */
  mobileAgenda?: boolean;
}) => {
  const scheduled = subjects.filter(hasSchedule);
  const unscheduled = subjects
    .filter((s) => !hasSchedule(s))
    .sort((a, b) => a.subject_name.localeCompare(b.subject_name));

  const subjectSlots = [...new Map(scheduled.map((s) => [`${s.time_start}-${s.time_end}`, s])).values()].map((s) => ({
    start: s.time_start!,
    end: s.time_end!,
    kind: null as ClassBreak["kind"] | null,
  }));
  const slots = [
    ...subjectSlots,
    ...breaks.map((b) => ({ start: b.time_start, end: b.time_end, kind: b.kind as ClassBreak["kind"] | null })),
  ].sort((a, b) => a.start.localeCompare(b.start) || a.end.localeCompare(b.end));

  if (subjects.length === 0) {
    return <p className="py-10 text-center italic text-gray-500">This class has no subjects yet.</p>;
  }

  return (
    <div className="space-y-4">
      {slots.length > 0 ? (
        <>
        {mobileAgenda ? <ScheduleAgenda scheduled={scheduled} breaks={breaks} /> : null}
        <div className={`overflow-x-auto rounded-lg border border-gray-200 bg-white${mobileAgenda ? " hidden md:block" : ""}`}>
          <table className="w-full min-w-[640px] table-fixed text-sm md:min-w-0">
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
                <tr key={`${slot.kind ?? "subject"}-${slot.start}-${slot.end}`} className="border-t border-gray-200">
                  <td className="whitespace-nowrap px-3 py-2 font-semibold text-gray-900">
                    {formatTime(slot.start)}-{formatTime(slot.end)}
                  </td>
                  {slot.kind ? (
                    <>
                      <td
                        colSpan={5}
                        className="bg-amber-100 px-2 py-2 text-center font-bold uppercase tracking-wider text-amber-900"
                      >
                        {BREAK_LABELS[slot.kind]}
                      </td>
                      <td className="bg-amber-50" />
                    </>
                  ) : (
                    DAYS.map((day) => {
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
                  }))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        </>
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
