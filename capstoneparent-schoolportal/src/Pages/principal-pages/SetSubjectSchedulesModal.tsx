import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Modal } from '@/components/ui/modal';
import { ClassScheduleTable, type ScheduledSubject } from '@/components/general/ClassScheduleTable';
import type { SubjectItem } from '@/Pages/principal-pages/types';
import {
  DAYS,
  DAY_NAMES,
  compareBySchedule,
  schedulesOverlap,
  type DayCode,
} from '@/lib/subjectSchedule';

export interface SubjectScheduleInput {
  time_start: string;
  time_end: string;
  days: DayCode[];
}

export type ScheduleSaver = (
  changes: { subject: SubjectItem; schedule: SubjectScheduleInput }[],
) => Promise<void>;

interface Draft {
  start: string;
  end: string;
  days: DayCode[];
}

interface Props {
  isOpen: boolean;
  onClose: () => void;
  subjects: SubjectItem[];
  /** Saves every changed subject; throws with a user-facing message on failure. */
  onSave: ScheduleSaver;
}

const toDraft = (s: SubjectItem): Draft => ({
  start: s.time_start ?? '',
  end: s.time_end ?? '',
  days: s.days,
});

const isEmpty = (d: Draft) => !d.start && !d.end && d.days.length === 0;
const isComplete = (d: Draft) => !!d.start && !!d.end && d.days.length > 0 && d.end > d.start;
const sameDraft = (a: Draft, b: Draft) =>
  a.start === b.start && a.end === b.end && [...a.days].sort().join() === [...b.days].sort().join();

/** Mounted only while open, so each opening starts from the saved schedules. */
const Body = ({ onClose, subjects, onSave }: Omit<Props, 'isOpen'>) => {
  const [drafts, setDrafts] = useState<Record<number, Draft>>(() =>
    Object.fromEntries(subjects.map((s) => [s.id, toDraft(s)])),
  );
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState('');

  const rows = [...subjects].sort(compareBySchedule);
  const update = (id: number, patch: Partial<Draft>) =>
    setDrafts((current) => ({ ...current, [id]: { ...current[id], ...patch } }));

  const rowError = (s: SubjectItem) => {
    const d = drafts[s.id];
    if (isEmpty(d) || isComplete(d)) return '';
    if (d.start && d.end && d.end <= d.start) return 'End time must be later than start time.';
    return 'Set start time, end time and at least one day.';
  };

  const overlapOf = (s: SubjectItem) => {
    const d = drafts[s.id];
    if (!isComplete(d)) return null;
    const mine = { time_start: d.start, time_end: d.end, days: d.days };
    return (
      subjects.find((o) => {
        const od = drafts[o.id];
        return (
          o.id !== s.id &&
          isComplete(od) &&
          schedulesOverlap(mine, { time_start: od.start, time_end: od.end, days: od.days })
        );
      }) ?? null
    );
  };

  const changed = subjects.filter((s) => !isEmpty(drafts[s.id]) && !sameDraft(drafts[s.id], toDraft(s)));
  const hasErrors = subjects.some((s) => rowError(s) || overlapOf(s));

  const preview: ScheduledSubject[] = subjects.map((s) => {
    const d = drafts[s.id];
    const ok = isComplete(d);
    return {
      srecord_id: s.id,
      subject_name: s.name,
      teacher: s.teacher_name ? { fname: s.teacher_name, lname: '' } : null,
      time_start: ok ? d.start : null,
      time_end: ok ? d.end : null,
      days: ok ? d.days : [],
    };
  });

  const handleSave = async () => {
    if (isSaving || hasErrors || changed.length === 0) return;
    setIsSaving(true);
    setError('');
    try {
      await onSave(
        changed.map((subject) => {
          const d = drafts[subject.id];
          return { subject, schedule: { time_start: d.start, time_end: d.end, days: d.days } };
        }),
      );
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save schedules.');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="space-y-5 px-6 pb-6">
      <section aria-label="Schedule preview" className="space-y-2">
        <h3 className="font-bold text-gray-900">Preview</h3>
        <ClassScheduleTable subjects={preview} />
      </section>

      <section aria-label="Subject schedules" className="space-y-2">
        <h3 className="font-bold text-gray-900">Subjects</h3>
        <div className="max-h-[40vh] space-y-2 overflow-y-auto pr-1">
          {rows.map((s) => {
            const d = drafts[s.id];
            const msg = rowError(s);
            const clash = overlapOf(s);
            return (
              <div key={s.id} className="rounded-lg border border-gray-300 bg-white p-3">
                <div className="grid items-center gap-3 md:grid-cols-[1fr_auto_auto_auto]">
                  <span className="font-semibold text-gray-900">{s.name}</span>
                  <label className="text-sm font-semibold text-gray-900">
                    Start
                    <Input
                      type="time"
                      value={d.start}
                      onChange={(e) => update(s.id, { start: e.target.value })}
                      disabled={isSaving}
                      className="mt-1 bg-white"
                    />
                  </label>
                  <label className="text-sm font-semibold text-gray-900">
                    End
                    <Input
                      type="time"
                      value={d.end}
                      onChange={(e) => update(s.id, { end: e.target.value })}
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
                              days: selected ? d.days.filter((x) => x !== day) : [...d.days, day],
                            })
                          }
                          className={`h-9 min-w-9 rounded-md border-2 px-2 text-sm font-bold transition-colors ${
                            selected
                              ? 'border-green-600 bg-(--button-green) text-white'
                              : 'border-gray-300 bg-white text-gray-700 hover:bg-gray-100'
                          }`}
                        >
                          {day}
                        </button>
                      );
                    })}
                  </fieldset>
                </div>
                {msg || clash ? (
                  <p role="alert" className="mt-2 text-sm font-semibold text-red-600">
                    {msg || `Overlaps with ${clash!.name}.`}
                  </p>
                ) : null}
              </div>
            );
          })}
        </div>
      </section>

      {error ? (
        <p role="alert" className="text-sm font-semibold text-red-600">
          {error}
        </p>
      ) : null}

      <div className="flex justify-end gap-3">
        <Button type="button" variant="outline" onClick={onClose} disabled={isSaving}>
          Cancel
        </Button>
        <Button
          type="button"
          onClick={() => void handleSave()}
          disabled={isSaving || hasErrors || changed.length === 0}
          className="bg-(--button-green) text-white hover:bg-green-700 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {isSaving ? 'Saving...' : 'Save Schedules'}
        </Button>
      </div>
    </div>
  );
};

export const SetSubjectSchedulesModal = ({ isOpen, onClose, ...rest }: Props) => {
  const [busy, setBusy] = useState(false);
  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Set Subject Schedules"
      contentClassName="max-w-6xl"
      isLoading={busy}
    >
      <Body
        {...rest}
        onClose={onClose}
        onSave={async (changes) => {
          setBusy(true);
          try {
            await rest.onSave(changes);
          } finally {
            setBusy(false);
          }
        }}
      />
    </Modal>
  );
};
