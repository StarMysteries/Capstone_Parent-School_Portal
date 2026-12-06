import { useEffect } from "react";
import { wasFeedbackShown } from "@/lib/api/base";
import { useApiFeedbackStore } from "@/lib/store/apiFeedbackStore";

/** Shows a query error once via the feedback store, unless apiFetch already showed it. */
export const useQueryErrorFeedback = (error: unknown, fallback: string) => {
  const showError = useApiFeedbackStore((state) => state.showError);

  useEffect(() => {
    if (!error || wasFeedbackShown(error)) return;
    showError(error instanceof Error && error.message ? error.message : fallback);
  }, [error, fallback, showError]);
};
