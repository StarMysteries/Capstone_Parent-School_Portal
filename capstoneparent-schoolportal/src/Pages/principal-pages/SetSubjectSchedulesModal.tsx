import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import {
  ClassScheduleTable,
  type ScheduledSubject,
} from "@/components/general/ClassScheduleTable";
import type { SubjectItem } from "@/Pages/principal-pages/types";
import {
  BREAK_KINDS,
  BREAK_LABELS,
  DAYS,
  DAY_NAMES,
  breakAsSchedule,
  compareBySchedule,
  schedulesOverlap,
  type BreakKind,
  type ClassBreak,
  type DayCode,
} from "@/lib/subjectSchedule";

export interface SubjectScheduleInput {
  time_start: string;
  time_end: string;
  days: DayCode[];
}

/** `breaks` is the full replacement list, or null when the breaks did not change. */
export type ScheduleSaver = (
  changes: { subject: SubjectItem; schedule: SubjectScheduleInput }[],
  breaks: ClassBreak[] | null,
) => Promise<void>;

interface Draft {
  start: string;
  end: string;
  days: DayCode[];
}

type BreakDrafts = Record<BreakKind, Draft>;

interface Props {
  isOpen: boolean;
  onClose: () => void;
  subjects: SubjectItem[];
  /** The class's saved recess/lunch. */
  breaks: ClassBreak[];
  /** Saves every changed subject and the breaks; throws with a user-facing message on failure. */
  onSave: ScheduleSaver;
}

const toDraft = (s: SubjectItem): Draft => ({
  start: s.time_start ?? "",
  end: s.time_end ?? "",
  days: s.days,
});

const toBreakDrafts = (breaks: ClassBreak[]): BreakDrafts => {
  const draft = (kind: BreakKind): Draft => {
    const b = breaks.find((x) => x.kind === kind);
    return { start: b?.time_start ?? "", end: b?.time_end ?? "", days: [] };
  };
  return { RECESS: draft("RECESS"), LUNCH: draft("LUNCH") };
};

const isBreakComplete = (d: Draft) => !!d.start && !!d.end && d.end > d.start;

const isEmpty = (d: Draft) => !d.start && !d.end && d.days.length === 0;
const isComplete = (d: Draft) =>
  !!d.start && !!d.end && d.days.length > 0 && d.end > d.start;
const sameDraft = (a: Draft, b: Draft) =>
  a.start === b.start &&
  a.end === b.end &&
  [...a.days].sort().join() === [...b.days].sort().join();

/** Mounted only while open, so each opening starts from the saved schedules. */
const Body = ({ onClose, subjects, breaks, onSave }: Omit<Props, "isOpen">) => {
  const [drafts, setDrafts] = useState<Record<number, Draft>>(() =>
    Object.fromEntries(subjects.map((s) => [s.id, toDraft(s)])),
  );
  const [breakDrafts, setBreakDrafts] = useState<BreakDrafts>(() =>
    toBreakDrafts(breaks),
  );
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState("");

  const listRef = useRef<HTMLDivElement>(null);
  const listContentRef = useRef<HTMLDivElement>(null);
  const [moreBelow, setMoreBelow] = useState(false);
  const measure = useCallback(() => {
    const el = listRef.current;
    if (el) setMoreBelow(el.scrollHeight - el.scrollTop - el.clientHeight > 4);
  }, []);
  useEffect(() => {
    const observer = new ResizeObserver(measure);
    if (listRef.current) observer.observe(listRef.current);
    if (listContentRef.current) observer.observe(listContentRef.current);
    return () => observer.disconnect();
  }, [measure]);

  const rows = [...subjects].sort(compareBySchedule);
  const update = (id: number, patch: Partial<Draft>) =>
    setDrafts((current) => ({
      ...current,
      [id]: { ...current[id], ...patch },
    }));

  const rowError = (s: SubjectItem) => {
    const d = drafts[s.id];
    if (isEmpty(d) || isComplete(d)) return "";
    if (d.start && d.end && d.end <= d.start)
      return "End time must be later than start time.";
    return "Set start time, end time and at least one day.";
  };

  /** Name of the subject or break a schedule clashes with, if any. */
  const clashOf = (
    mine: { time_start: string; time_end: string; days: DayCode[] },
    skip: { subjectId?: number; kind?: BreakKind },
  ) => {
    const subject = subjects.find((o) => {
      const od = drafts[o.id];
      return (
        o.id !== skip.subjectId &&
        isComplete(od) &&
        schedulesOverlap(mine, {
          time_start: od.start,
          time_end: od.end,
          days: od.days,
        })
      );
    });
    if (subject) return subject.name;
    const brk = BREAK_KINDS.find(
      (k) =>
        k !== skip.kind &&
        isBreakComplete(breakDrafts[k]) &&
        schedulesOverlap(
          mine,
          breakAsSchedule({
            time_start: breakDrafts[k].start,
            time_end: breakDrafts[k].end,
          }),
        ),
    );
    return brk ? BREAK_LABELS[brk] : null;
  };

  const overlapOf = (s: SubjectItem) => {
    const d = drafts[s.id];
    if (!isComplete(d)) return null;
    return clashOf(
      { time_start: d.start, time_end: d.end, days: d.days },
      { subjectId: s.id },
    );
  };

  const breakError = (kind: BreakKind) => {
    const d = breakDrafts[kind];
    if (!d.start && !d.end) return "";
    if (!d.start || !d.end)
      return "Set both start and end time, or leave both blank.";
    if (d.end <= d.start) return "End time must be later than start time.";
    const clash = clashOf(
      breakAsSchedule({ time_start: d.start, time_end: d.end }),
      { kind },
    );
    return clash ? `Overlaps with ${clash}.` : "";
  };

  const updateBreak = (kind: BreakKind, patch: Partial<Draft>) =>
    setBreakDrafts((current) => ({
      ...current,
      [kind]: { ...current[kind], ...patch },
    }));

  const savedBreaks = toBreakDrafts(breaks);
  const breaksChanged = BREAK_KINDS.some(
    (k) => !sameDraft(breakDrafts[k], savedBreaks[k]),
  );

  const changed = subjects.filter(
    (s) => !isEmpty(drafts[s.id]) && !sameDraft(drafts[s.id], toDraft(s)),
  );
  const hasErrors =
    subjects.some((s) => rowError(s) || overlapOf(s)) ||
    BREAK_KINDS.some((k) => breakError(k));

  const preview: ScheduledSubject[] = subjects.map((s) => {
    const d = drafts[s.id];
    const ok = isComplete(d);
    return {
      srecord_id: s.id,
      subject_name: s.name,
      teacher: s.teacher_name ? { fname: s.teacher_name, lname: "" } : null,
      time_start: ok ? d.start : null,
      time_end: ok ? d.end : null,
      days: ok ? d.days : [],
    };
  });

  const previewBreaks: ClassBreak[] = BREAK_KINDS.filter((k) =>
    isBreakComplete(breakDrafts[k]),
  ).map((kind) => ({
    kind,
    time_start: breakDrafts[kind].start,
    time_end: breakDrafts[kind].end,
  }));

  const nothingToSave = changed.length === 0 && !breaksChanged;

  const handleSave = async () => {
    if (isSaving || hasErrors || nothingToSave) return;
    setIsSaving(true);
    setError("");
    try {
      await onSave(
        changed.map((subject) => {
          const d = drafts[subject.id];
          return {
            subject,
            schedule: { time_start: d.start, time_end: d.end, days: d.days },
          };
        }),
        breaksChanged ? previewBreaks : null,
      );
      onClose();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to save schedules.",
      );
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <div className="relative min-h-0 flex-1">
        <div
          ref={listRef}
          onScroll={measure}
          className="h-full overflow-y-auto pr-2 [scrollbar-color:#6b7280_#e5e7eb] [scrollbar-width:thin] [&::-webkit-scrollbar]:w-2.5 [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:bg-gray-500 [&::-webkit-scrollbar-track]:rounded-full [&::-webkit-scrollbar-track]:bg-gray-200"
        >
          <div ref={listContentRef} className="flex flex-col gap-3">
            <section
              aria-label="Breaks"
              className="space-y-2 rounded-lg border-2 border-amber-300 bg-amber-50 p-3"
            >
              <h3 className="font-bold text-gray-900">
                Breaks{" "}
                <span className="text-sm font-normal text-gray-600">
                  (Monday to Friday, leave blank for none)
                </span>
              </h3>
              <div className="grid gap-2 md:grid-cols-2">
                {BREAK_KINDS.map((kind) => {
                  const d = breakDrafts[kind];
                  const msg = breakError(kind);
                  return (
                    <div key={kind}>
                      <div className="grid grid-cols-[5rem_1fr_1fr] items-center gap-2">
                        <span className="font-semibold text-gray-900">
                          {BREAK_LABELS[kind]}
                        </span>
                        <Input
                          type="time"
                          aria-label={`${BREAK_LABELS[kind]} start`}
                          value={d.start}
                          onChange={(e) =>
                            updateBreak(kind, { start: e.target.value })
                          }
                          disabled={isSaving}
                          className="bg-white"
                        />
                        <Input
                          type="time"
                          aria-label={`${BREAK_LABELS[kind]} end`}
                          value={d.end}
                          onChange={(e) =>
                            updateBreak(kind, { end: e.target.value })
                          }
                          disabled={isSaving}
                          className="bg-white"
                        />
                      </div>
                      {msg ? (
                        <p
                          role="alert"
                          className="mt-1 text-sm font-semibold text-red-600"
                        >
                          {msg}
                        </p>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            </section>

            <section
              aria-label="Schedule preview"
              className="flex flex-col gap-2"
            >
              <h3 className="font-bold text-gray-900">Preview</h3>
              <div>
                <ClassScheduleTable subjects={preview} breaks={previewBreaks} />
              </div>
            </section>

            <section
              aria-label="Subject schedules"
              className="flex flex-col gap-2"
            >
              <h3 className="font-bold text-gray-900">Subjects</h3>
              <div className="space-y-2">
                {rows.map((s) => {
                  const d = drafts[s.id];
                  const msg = rowError(s);
                  const clash = overlapOf(s);
                  return (
                    <div
                      key={s.id}
                      className="rounded-lg border border-gray-300 bg-white p-3"
                    >
                      <div className="grid items-center gap-3 md:grid-cols-[1fr_auto_auto_auto]">
                        <span className="font-semibold text-gray-900">
                          {s.name}
                        </span>
                        <label className="text-sm font-semibold text-gray-900">
                          Start
                          <Input
                            type="time"
                            value={d.start}
                            onChange={(e) =>
                              update(s.id, { start: e.target.value })
                            }
                            disabled={isSaving}
                            className="mt-1 bg-white"
                          />
                        </label>
                        <label className="text-sm font-semibold text-gray-900">
                          End
                          <Input
                            type="time"
                            value={d.end}
                            onChange={(e) =>
                              update(s.id, { end: e.target.value })
                            }
                            disabled={isSaving}
                            className="mt-1 bg-white"
                          />
                        </label>
                        <fieldset className="flex flex-wrap gap-1">
                          <legend className="sr-only">Days for {s.name}</legend>
                          {DAYS.map((day) => {
                            const selected = d.days.includes(day);
                            return (
                              <button
                                key={day}
                                type="button"
                                title={DAY_NAMES[day]}
                                aria-pressed={selected}
                                disabled={isSaving}
                                onClick={() =>
                                  update(s.id, {
                                    days: selected
                                      ? d.days.filter((x) => x !== day)
                                      : [...d.days, day],
                                  })
                                }
                                className={`h-9 min-w-9 rounded-md border-2 px-2 text-sm font-bold transition-colors ${
                                  selected
                                    ? "border-green-600 bg-(--button-green) text-white"
                                    : "border-gray-300 bg-white text-gray-700 hover:bg-gray-100"
                                }`}
                              >
                                {day}
                              </button>
                            );
                          })}
                        </fieldset>
                      </div>
                      {msg || clash ? (
                        <p
                          role="alert"
                          className="mt-2 text-sm font-semibold text-red-600"
                        >
                          {msg || `Overlaps with ${clash}.`}
                        </p>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            </section>
          </div>
        </div>
        {moreBelow ? (
          <>
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 bottom-0 h-12 rounded-b-lg bg-linear-to-t from-yellow-100 to-transparent"
            />
            <span
              aria-live="polite"
              className="pointer-events-none absolute bottom-1 left-1/2 -translate-x-1/2 rounded-full bg-gray-800 px-3 py-1 text-xs font-semibold text-white"
            >
              Scroll down to see the rest of the modal &darr;
            </span>
          </>
        ) : null}
      </div>

      {error ? (
        <p role="alert" className="text-sm font-semibold text-red-600">
          {error}
        </p>
      ) : null}

      <div className="flex shrink-0 justify-end gap-3">
        <Button
          type="button"
          variant="outline"
          onClick={onClose}
          disabled={isSaving}
        >
          Cancel
        </Button>
        <Button
          type="button"
          onClick={() => void handleSave()}
          disabled={isSaving || hasErrors || nothingToSave}
          className="bg-(--button-green) text-white hover:bg-green-700 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {isSaving ? "Saving..." : "Save Schedules"}
        </Button>
      </div>
    </div>
  );
};

export const SetSubjectSchedulesModal = ({
  isOpen,
  onClose,
  ...rest
}: Props) => {
  const [busy, setBusy] = useState(false);
  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Set Subject Schedules"
      contentClassName="flex h-[92dvh] max-w-6xl flex-col overflow-hidden"
      bodyClassName="flex min-h-0 flex-1 flex-col pb-4"
      isLoading={busy}
    >
      <Body
        {...rest}
        onClose={onClose}
        onSave={async (changes, breaks) => {
          setBusy(true);
          try {
            await rest.onSave(changes, breaks);
          } finally {
            setBusy(false);
          }
        }}
      />
    </Modal>
  );
};
