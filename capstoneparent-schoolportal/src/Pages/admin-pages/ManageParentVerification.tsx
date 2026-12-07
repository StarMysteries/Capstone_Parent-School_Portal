import { useEffect, useMemo, useState } from "react";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { RotateCw } from "lucide-react";
import { RoleAwareNavbar } from "@/components/general/RoleAwareNavbar";
import { StatusDropdown } from "../../components/general/StatusDropdown";
import {
  ParentsVerificationModal,
  type ParentVerificationRecord,
} from "@/components/admin/ParentsVerificationModal";
import {
  parentsApi,
  normalizeRegistration,
  REGISTRATION_STATUS_LABELS,
  type MissingDocumentKey,
  type ParentRegistrationStatus,
} from "@/lib/api/parentsApi";
import { useAuthStore } from "@/lib/store/authStore";
import { useApiFeedbackStore } from "@/lib/store/apiFeedbackStore";
import { ActionConfirmationModal } from "@/components/general/ActionConfirmationModal";
import { adminKeys, PARENT_REGISTRATIONS_ROOT } from "@/lib/queryKeys.admin";
import { useQueryErrorFeedback } from "@/lib/useQueryErrorFeedback";

const EMPTY_VERIFICATIONS: ParentVerificationRecord[] = [];

type VerificationStatus = ParentVerificationRecord["status"];

const isVerificationStatus = (
  value: ParentRegistrationStatus | "all",
): value is VerificationStatus => value !== "all";

export const ManageParentVerification = () => {
  const isAdmin = useAuthStore((state) => state.user?.role) === "admin";
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<ParentRegistrationStatus | "all">("all");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [selectedVerificationId, setSelectedVerificationId] = useState<number | null>(null);
  const [modalRemarks, setModalRemarks] = useState("");
  const [missingDocuments, setMissingDocuments] = useState<MissingDocumentKey[]>([]);
  const [isConfirmingReject, setIsConfirmingReject] = useState(false);
  const [pendingAction, setPendingAction] = useState<"VERIFIED" | "NEEDS_REVISION" | "REVOKE" | null>(null);
  const [submittingState, setSubmittingState] = useState<"approving" | "revising" | "denying" | "revoking" | null>(null);
  const { showSuccess, showError } = useApiFeedbackStore();
  const queryClient = useQueryClient();

  const registrationsKey = adminKeys.parentRegistrations(statusFilter);
  const registrationsQuery = useQuery({
    queryKey: registrationsKey,
    queryFn: async () =>
      (await parentsApi.getRegistrations(statusFilter)).data.map(normalizeRegistration),
    placeholderData: keepPreviousData,
  });
  const verifications = registrationsQuery.data ?? EMPTY_VERIFICATIONS;
  const isLoading = registrationsQuery.isFetching;
  useQueryErrorFeedback(registrationsQuery.error, "Failed to load parent registrations");
  const refreshRegistrations = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: PARENT_REGISTRATIONS_ROOT }),
      // Verification status also drives what parents see.
      queryClient.invalidateQueries({ queryKey: ["parent"] }),
    ]);

  const selectedVerification = useMemo(
    () =>
      verifications.find((verification) => verification.id === selectedVerificationId) ??
      null,
    [selectedVerificationId, verifications],
  );

  const formatDate = (value: string) => {
    const parsedDate = new Date(value);
    if (Number.isNaN(parsedDate.getTime())) return value;

    return new Intl.DateTimeFormat("en-US", {
      month: "long",
      day: "numeric",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: true,
    }).format(parsedDate);
  };

  useEffect(() => {
    if (selectedVerificationId !== null && !selectedVerification) {
      setSelectedVerificationId(null);
      setModalRemarks("");
    }
  }, [selectedVerification, selectedVerificationId]);

  const filteredVerifications = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    const fromDateMs = fromDate ? new Date(`${fromDate}T00:00:00`).getTime() : null;
    const toDateMs = toDate ? new Date(`${toDate}T23:59:59.999`).getTime() : null;

    let filtered = verifications.filter((verification) => {
      if (!query) return true;

      return [
        verification.parentName,
        verification.email,
        verification.contactNumber,
        verification.address,
        verification.studentNames.join(" "),
      ]
        .join(" ")
        .toLowerCase()
        .includes(query);
    });

    if (fromDateMs !== null || toDateMs !== null) {
      filtered = filtered.filter((verification) => {
        const submittedAt = new Date(verification.submittedAt).getTime();
        if (Number.isNaN(submittedAt)) return false;
        if (fromDateMs !== null && submittedAt < fromDateMs) return false;
        if (toDateMs !== null && submittedAt > toDateMs) return false;
        return true;
      });
    }

    return filtered;
  }, [verifications, searchQuery, fromDate, toDate]);

  const getStatusColor = (status: VerificationStatus) => {
    switch (status) {
      case "PENDING":
        return "text-(--status-pending)";
      case "NEEDS_REVISION":
        return "text-orange-600";
      case "DENIED":
        return "text-(--status-denied)";
      case "VERIFIED":
        return "text-(--status-verified)";
      default:
        return "text-gray-900";
    }
  };

  const openVerification = (verification: ParentVerificationRecord) => {
    setSelectedVerificationId(verification.id);
    setModalRemarks(verification.remarks ?? "");
    setMissingDocuments([]);
    // Document links are signed for 10 minutes: refetch so they are fresh on open.
    parentsApi
      .getRegistrationById(verification.id)
      .then((res) => {
        const fresh = normalizeRegistration(res.data);
        queryClient.setQueryData<ParentVerificationRecord[]>(registrationsKey, (prev) =>
          prev?.map((v) => (v.id === fresh.id ? fresh : v)),
        );
      })
      .catch(() => undefined);
  };

  const closeVerification = () => {
    setSelectedVerificationId(null);
    setModalRemarks("");
    setMissingDocuments([]);
  };

  const clearFilters = () => {
    setSearchQuery("");
    setStatusFilter("all");
    setFromDate("");
    setToDate("");
  };
  const hasActiveFilters =
    searchQuery.trim() !== "" ||
    statusFilter !== "all" ||
    fromDate !== "" ||
    toDate !== "";

  const updateVerification = async (
    nextStatus: "VERIFIED" | "NEEDS_REVISION" | "DENIED",
    confirmed = false,
  ) => {
    if (!selectedVerification) return;
    if (nextStatus !== "VERIFIED" && !modalRemarks.trim()) {
      showError(
        nextStatus === "DENIED"
          ? "Remarks are required when rejecting a registration"
          : "Remarks are required when requesting a revision",
      );
      return;
    }
    if (nextStatus === "DENIED" && !confirmed) {
      setIsConfirmingReject(true);
      return;
    }

    setSubmittingState(
      nextStatus === "VERIFIED" ? "approving" : nextStatus === "DENIED" ? "denying" : "revising",
    );
    try {
      await parentsApi.verifyRegistration(
        selectedVerification.id,
        {
          status: nextStatus,
          remarks: modalRemarks.trim() || undefined,
          missing_documents: nextStatus === "NEEDS_REVISION" ? missingDocuments : undefined,
        },
        { skipSuccessFeedback: true },
      );
      // Reload silently so the success toast is not cleared
      await refreshRegistrations();
      closeVerification();
      if (nextStatus === "VERIFIED") {
        showSuccess("Application approved. A confirmation email is being sent to the parent.");
      } else if (nextStatus === "DENIED") {
        showSuccess("Registration rejected. A notification email is being sent to the parent.");
      } else {
        showSuccess("Revision requested. The parent will see the flagged documents in the portal.");
      }
    } catch (error) {
      showError(
        error instanceof Error ? error.message : "Failed to update verification",
      );
    } finally {
      setSubmittingState(null);
      setPendingAction(null);
    }
  };

  const revokeVerification = async () => {
    if (!selectedVerification) return;
    if (!modalRemarks.trim()) {
      showError("Remarks are required when revoking a verification");
      return;
    }

    setSubmittingState("revoking");
    try {
      await parentsApi.revokeRegistration(selectedVerification.id, modalRemarks.trim());
      await refreshRegistrations();
      closeVerification();
      showSuccess("Verification revoked. A notification email is being sent to the parent.");
    } catch (error) {
      showError(error instanceof Error ? error.message : "Failed to revoke verification");
    } finally {
      setSubmittingState(null);
      setPendingAction(null);
    }
  };

  const requestAction = (action: "VERIFIED" | "NEEDS_REVISION" | "REVOKE") => {
    if (action === "NEEDS_REVISION" && !modalRemarks.trim()) {
      showError("Remarks are required when requesting a revision");
      return;
    }
    if (action === "REVOKE" && !modalRemarks.trim()) {
      showError("Remarks are required when revoking a verification");
      return;
    }
    setPendingAction(action);
  };

  const confirmPendingAction = () => {
    if (pendingAction === "REVOKE") void revokeVerification();
    else if (pendingAction) void updateVerification(pendingAction);
  };

  const pendingCopy = {
    VERIFIED: {
      title: "Approve Application",
      message: "Approve this application? The parent will be verified and an approval email will be sent to the parent.",
      confirmLabel: "Approve",
    },
    NEEDS_REVISION: {
      title: "Request Revision",
      message: "Mark this application as Needs Revision? The parent will see your remarks and flagged documents and must resubmit.",
      confirmLabel: "Needs Revision",
    },
    REVOKE: {
      title: "Revoke Verification",
      message: "Revoke this parent's verification? Their verified status will be removed and a notification email will be sent to the parent.",
      confirmLabel: "Revoke",
    },
  } as const;

  return (
    <div className="min-h-screen">
      <RoleAwareNavbar />
      <div className="px-4 pt-10 text-center sm:pt-12">
        <h1 className="text-4xl font-semibold tracking-tight text-gray-900 sm:text-5xl">
          Manage Parent Verification
        </h1>
        <p className="mt-3 text-base text-gray-600">
          Review parent account verification requests and approve, deny or request revisions.
        </p>
      </div>
      <div className="mx-auto max-w-6xl px-4 py-8">
        <div className="rounded-lg bg-white p-8 shadow-md">
          <div className="mb-8 flex flex-wrap items-center justify-between gap-4">
            <div className="flex flex-wrap items-center gap-4">
              <input aria-label="Search"
                type="text"
                placeholder="Search..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-64 rounded-md border border-gray-300 px-4 py-2 focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
              <StatusDropdown
                value={isVerificationStatus(statusFilter) ? statusFilter : "all"}
                onChange={(value) =>
                  setStatusFilter(value === "all" ? "all" : (value as ParentRegistrationStatus))
                }
                options={[
                  { value: "all", label: "Status" },
                  {
                    value: "PENDING",
                    label: "Pending",
                    className: "text-(--status-pending)",
                  },
                  {
                    value: "NEEDS_REVISION",
                    label: "Needs Revision",
                    className: "text-orange-600",
                  },
                  {
                    value: "DENIED",
                    label: "Rejected",
                    className: "text-(--status-denied)",
                  },
                  {
                    value: "VERIFIED",
                    label: "Approved",
                    className: "text-(--status-verified)",
                  },
                ]}
              />
              <div className="flex flex-wrap items-center gap-3">
                <label className="flex items-center gap-2 rounded-md border border-gray-300 bg-white px-3 py-2">
                  <span className="text-sm font-medium text-gray-700">From</span>
                  <input
                    type="date"
                    value={fromDate}
                    max={toDate || undefined}
                    onChange={(e) => setFromDate(e.target.value)}
                    className="min-w-36 bg-transparent text-sm text-gray-900 focus:outline-none [color-scheme:light]"
                  />
                </label>
                <label className="flex items-center gap-2 rounded-md border border-gray-300 bg-white px-3 py-2">
                  <span className="text-sm font-medium text-gray-700">To</span>
                  <input
                    type="date"
                    value={toDate}
                    min={fromDate || undefined}
                    onChange={(e) => setToDate(e.target.value)}
                    className="min-w-36 bg-transparent text-sm text-gray-900 focus:outline-none [color-scheme:light]"
                  />
                </label>
                <button
                  type="button"
                  onClick={() => void registrationsQuery.refetch()}
                  className="rounded-md border border-gray-300 bg-white px-4 py-2 text-sm font-medium text-gray-700 transition-colors hover:bg-gray-50 flex items-center gap-2"
                  disabled={isLoading}
                >
                  <RotateCw className={`h-4 w-4 ${isLoading ? "animate-spin" : ""}`} />
                  Refresh
                </button>
                {hasActiveFilters ? (
                  <button
                    type="button"
                    onClick={clearFilters}
                    className="rounded-md border border-red-300 bg-red-500 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-red-600"
                  >
                    Clear Filter
                  </button>
                ) : null}
              </div>
            </div>
          </div>



          <div className="overflow-x-auto">
            <table className="w-full border-collapse">
              <thead>
                <tr className="border-b border-gray-200 bg-gray-50">
                  <th className="px-6 py-4 text-left font-semibold text-gray-700">
                    Parent Name
                  </th>
                  <th className="px-6 py-4 text-left font-semibold text-gray-700">
                    Status
                  </th>
                  <th className="px-6 py-4 text-left font-semibold text-gray-700">
                    Date Submitted
                  </th>
                  {isAdmin && (
                    <th className="px-6 py-4 text-left font-semibold text-gray-700">
                      Reviewed By
                    </th>
                  )}
                </tr>
              </thead>
              <tbody>
                {isLoading ? (
                  <tr>
                    <td colSpan={isAdmin ? 4 : 3} className="py-8 text-center text-gray-500">
                      Loading parent registrations...
                    </td>
                  </tr>
                ) : filteredVerifications.length === 0 ? (
                  <tr>
                    <td colSpan={isAdmin ? 4 : 3} className="py-8 text-center text-gray-500">
                      No verifications found
                    </td>
                  </tr>
                ) : (
                  filteredVerifications.map((verification) => (
                    <tr
                      key={verification.id}
                      className="cursor-pointer border-b border-gray-200 hover:bg-gray-50"
                      onClick={() => openVerification(verification)}
                    >
                      <td className="px-6 py-4">{verification.parentName}</td>
                      <td className={`px-6 py-4 font-bold ${getStatusColor(verification.status)}`}>
                        {verification.status === "PENDING"
                          ? "Pending Verification"
                          : REGISTRATION_STATUS_LABELS[verification.status]}
                      </td>
                      <td className="px-6 py-4">{formatDate(verification.submittedAt)}</td>
                      {isAdmin && (
                        <td className="px-6 py-4">{verification.reviewerName || "-"}</td>
                      )}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      <ParentsVerificationModal
        isOpen={Boolean(selectedVerification)}
        verification={selectedVerification}
        remarks={modalRemarks}
        submittingState={submittingState}
        missingDocuments={missingDocuments}
        onRemarksChange={setModalRemarks}
        onMissingDocumentsChange={setMissingDocuments}
        onApprove={() => requestAction("VERIFIED")}
        onRequestRevision={() => requestAction("NEEDS_REVISION")}
        onDeny={() => void updateVerification("DENIED")}
        onRevoke={() => requestAction("REVOKE")}
        onClose={closeVerification}
      />

      <ActionConfirmationModal
        isOpen={pendingAction !== null}
        onClose={() => setPendingAction(null)}
        onConfirm={confirmPendingAction}
        isLoading={submittingState !== null}
        title={pendingAction ? pendingCopy[pendingAction].title : ""}
        message={pendingAction ? pendingCopy[pendingAction].message : ""}
        confirmLabel={pendingAction ? pendingCopy[pendingAction].confirmLabel : undefined}
        confirmVariant={pendingAction === "REVOKE" ? "destructive" : "primary"}
      />

      <ActionConfirmationModal
        isOpen={isConfirmingReject}
        onClose={() => setIsConfirmingReject(false)}
        onConfirm={() => {
          setIsConfirmingReject(false);
          void updateVerification("DENIED", true);
        }}
        title="Reject Registration"
        message="Rejecting is final. The parent cannot resubmit this registration. Use Needs Revision if documents only need fixing."
        confirmLabel="Reject"
        confirmVariant="destructive"
      />
    </div>
  );
};
