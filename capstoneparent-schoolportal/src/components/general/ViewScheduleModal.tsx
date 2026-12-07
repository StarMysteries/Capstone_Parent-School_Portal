import { useEffect, useState } from "react";
import { Loader2, X } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { apiFetch, bearerHeaders } from "@/lib/api/base";
import { ClassScheduleTable, type ScheduledSubject } from "@/components/general/ClassScheduleTable";
import { getClassBreaks } from "@/lib/api/classBreaks";
import type { ClassBreak } from "@/lib/subjectSchedule";

// Mounted only while the dialog is open, so every opening starts with a fresh load.
const ScheduleBody = ({ classId }: { classId?: number }) => {
  const [subjects, setSubjects] = useState<ScheduledSubject[]>([]);
  const [breaks, setBreaks] = useState<ClassBreak[]>([]);
  const [isLoading, setIsLoading] = useState(Boolean(classId));
  const [error, setError] = useState("");

  useEffect(() => {
    if (!classId) return;
    let cancelled = false;
    Promise.all([
      apiFetch<{ data: { subjects: ScheduledSubject[] } }>(`/classes/${classId}/schedule`, {
        headers: bearerHeaders(),
        skipErrorFeedback: true,
      }),
      getClassBreaks(classId).catch(() => [] as ClassBreak[]),
    ])
      .then(([res, classBreaks]) => {
        if (cancelled) return;
        setSubjects(res.data.subjects);
        setBreaks(classBreaks);
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : "Failed to load the class schedule");
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [classId]);

  if (isLoading) {
    return (
      <div className="flex justify-center py-12">
        <Loader2 className="h-8 w-8 animate-spin text-green-600" />
      </div>
    );
  }
  if (error) {
    return (
      <p role="alert" className="py-10 text-center font-semibold text-red-600">
        {error}
      </p>
    );
  }
  return <ClassScheduleTable subjects={subjects} breaks={breaks} />;
};

interface ViewScheduleModalProps {
  isOpen: boolean;
  onClose: () => void;
  classId?: number;
  className?: string;
}

export const ViewScheduleModal = ({
  isOpen,
  onClose,
  classId,
  className = "N/A",
}: ViewScheduleModalProps) => (
  <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
    <DialogContent className="flex max-h-[95vh] w-[96vw] max-w-6xl flex-col gap-0 overflow-hidden border-none bg-[#FFFACD] p-0 sm:max-w-6xl" showCloseButton={false}>
      <DialogHeader className="px-6 pb-3 pt-5">
        <div className="flex items-center justify-between">
          <DialogTitle className="text-2xl font-bold text-gray-900">
            Class Schedule - {className}
          </DialogTitle>
          <button
            onClick={onClose}
            className="text-red-600 hover:text-red-700 transition-colors"
            aria-label="Close"
          >
            <X className="h-8 w-8 font-bold" strokeWidth={3} />
          </button>
        </div>
        <DialogDescription className="text-gray-600">
          Weekly schedule of this class's subjects.
        </DialogDescription>
      </DialogHeader>

      <div className="min-h-0 flex-1 overflow-y-auto px-6 pb-5">
        <ScheduleBody classId={classId} />
      </div>
    </DialogContent>
  </Dialog>
);
