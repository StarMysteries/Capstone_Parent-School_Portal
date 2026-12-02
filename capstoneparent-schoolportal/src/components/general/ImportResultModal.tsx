import { AlertTriangle, CheckCircle2, Minus, Plus, RefreshCw, XCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/dialog';
import { formatImportFailure, type ImportSummaryData } from '@/lib/importSummary';

interface ImportResultModalProps {
  isOpen: boolean;
  onClose: () => void;
  summary: ImportSummaryData | null;
  /** File-level error (nothing was imported). Shown instead of the summary. */
  errorMessage?: string | null;
}

type ImportStatus = 'success' | 'partial' | 'failed';

const getStatus = (summary: ImportSummaryData): ImportStatus => {
  if (summary.failed === 0) return 'success';
  if (summary.failed >= summary.totalProcessed) return 'failed';
  return 'partial';
};

const statusConfig = {
  success: { title: 'Import Completed', icon: CheckCircle2, className: 'text-emerald-500' },
  partial: { title: 'Import Completed with Errors', icon: AlertTriangle, className: 'text-amber-500' },
  failed: { title: 'Import Failed', icon: XCircle, className: 'text-red-500' },
} as const;

const plural = (count: number) => (count === 1 ? '' : 's');

const summaryItems = (summary: ImportSummaryData) => [
  {
    label: `${summary.replaced} record${plural(summary.replaced)} replaced`,
    icon: RefreshCw,
    className: 'text-emerald-600',
  },
  {
    label: `${summary.added} record${plural(summary.added)} added`,
    icon: Plus,
    className: 'text-emerald-600',
  },
  {
    label: `${summary.unchanged} record${plural(summary.unchanged)} unchanged`,
    icon: Minus,
    className: 'text-gray-500',
  },
  {
    label: `${summary.failed} record${plural(summary.failed)} failed`,
    icon: XCircle,
    className: summary.failed > 0 ? 'text-red-600' : 'text-gray-500',
  },
];

export const ImportResultModal = ({
  isOpen,
  onClose,
  summary,
  errorMessage,
}: ImportResultModalProps) => {
  if (!summary && !errorMessage) {
    return null;
  }

  // "Intro. First problems: Row 3 ... | Row 4 ..." -> intro + one bullet per problem.
  const errorLines = (errorMessage ?? '')
    .replace(/(First problems?:)\s*/, '$1|')
    .split('|')
    .map((line) => line.trim())
    .filter(Boolean);

  const status: ImportStatus = errorMessage || !summary ? 'failed' : getStatus(summary);
  const { title, icon: StatusIcon, className: statusClass } = statusConfig[status];
  const warnings = summary?.warnings ?? [];

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        className="max-h-[90vh] w-[calc(100%-2rem)] max-w-[540px] overflow-y-auto border border-gray-200 bg-white p-0"
        showCloseButton={false}
      >
        <div className="min-w-0 px-5 pb-5 pt-6 sm:px-8">
          <div className="flex items-center gap-3">
            <StatusIcon className={`h-7 w-7 shrink-0 ${statusClass}`} />
            <DialogTitle className="min-w-0 break-words text-xl font-bold leading-tight text-gray-900 sm:text-2xl">
              {title}
            </DialogTitle>
          </div>

          {errorMessage || !summary ? (
            <>
              <DialogDescription className="sr-only">The file could not be imported.</DialogDescription>
              <div className="mt-5 break-words rounded-md border border-red-200 bg-red-50 p-4 text-base text-red-700">
                {errorLines.length > 1 ? (
                  <>
                    <p className="font-semibold">{errorLines[0]}</p>
                    <ul className="mt-2 list-disc space-y-1 pl-6 text-sm">
                      {errorLines.slice(1).map((line, index) => (
                        <li key={`${line}-${index}`}>{line}</li>
                      ))}
                    </ul>
                  </>
                ) : (
                  <p>{errorMessage}</p>
                )}
              </div>
            </>
          ) : (
            <>
              <DialogDescription className="mt-4 break-words text-base text-gray-700">
                {summary.message ?? 'The import has finished.'}
              </DialogDescription>

              <div className="mt-5 grid min-w-0 gap-6 md:grid-cols-2">
                <div className="min-w-0">
                  <h3 className="text-lg font-bold text-gray-900">Summary</h3>
                  <div className="mt-3 space-y-3">
                    {summaryItems(summary).map(({ label, icon: Icon, className }) => (
                      <div key={label} className="flex items-center gap-3">
                        <Icon className={`h-5 w-5 shrink-0 ${className}`} />
                        <p className={`min-w-0 break-words text-base ${className}`}>{label}</p>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="min-w-0">
                  <h3 className="text-lg font-bold text-gray-900">Failed Records</h3>
                  <div className="mt-3 max-h-56 min-w-0 space-y-3 overflow-y-auto pr-1">
                    {summary.failures.length > 0 ? (
                      summary.failures.map((failure, index) => (
                        <p
                          key={`${failure.input}-${index}`}
                          className="break-words text-sm leading-6 text-gray-900"
                        >
                          {formatImportFailure(failure)}
                        </p>
                      ))
                    ) : (
                      <p className="text-base text-gray-500">No failed records.</p>
                    )}
                  </div>
                </div>
              </div>

              {warnings.length > 0 ? (
                <div className="mt-5 min-w-0 rounded-md border border-amber-200 bg-amber-50 p-3">
                  <h3 className="text-sm font-bold text-amber-800">Warnings</h3>
                  <ul className="mt-2 max-h-32 list-disc space-y-1 overflow-y-auto pl-5 text-sm text-amber-800">
                    {warnings.map((warning, index) => (
                      <li key={`${warning}-${index}`} className="break-words">
                        {warning}
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}

              <p className="mt-6 text-center text-lg font-bold text-gray-900">
                Total processed: {summary.totalProcessed}
              </p>
            </>
          )}

          <div className="mt-6 flex justify-end">
            <Button
              type="button"
              onClick={onClose}
              className="h-11 rounded-xl bg-[#58af7b] px-8 text-lg font-semibold text-white hover:bg-[#4ca16f]"
            >
              Close
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
};
