import { NavbarParent } from "@/components/parent/NavbarParent";
import { ApplyRegistrationModal } from "@/components/parent/RegistrationModal";
import { PendingDetailsModal } from "@/components/parent/PendingDetailsModal";
import { DeniedDetailsModal, type DeniedProfileForm } from "@/components/parent/DeniedDetailsModal";
import type { PendingUploads, UploadedDoc } from "@/components/parent/parentModalTypes";
import { Button } from "@/components/ui/button";
import { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { ChevronDown, Info } from "lucide-react";
import { useApiFeedbackStore } from "@/lib/store/apiFeedbackStore";
import { useParentStore } from "@/lib/store/parentStore";
import { useAuthStore } from "@/lib/store/authStore";
import { usersApi } from "@/lib/api/usersApi";
import {
  REGISTRATION_STATUS_LABELS,
  missingDocumentLabel,
  type ParentChild,
  type ParentRegistrationEntry,
  type ParentRegistrationStatus,
} from "@/lib/api/parentsApi";
import { validateFiles } from "@/lib/fileValidation";
import { resolveMediaUrl, wasFeedbackShown } from "@/lib/api/base";
import type { StudentSearchResult } from "@/lib/api";

// A unified card shape used internally for rendering
interface ChildCard {
  student_id: number;
  fname: string;
  lname: string;
  lrn_number: string;
  status: string;
  // For verified/enrolled
  grade_level?: { grade_level: string };
  section?: { section_name: string; adviser?: { fname: string; lname: string } | null };
  syear_start?: number;
  syear_end?: number;
  // For pending/denied — comes from the registration record
  date_submitted?: string;
  remarks?: string | null;
  missing_documents?: string[];
  uploadedFiles?: { name: string; url?: string }[];
  pr_id?: number;
}

const statusLabel = (status: string) =>
  REGISTRATION_STATUS_LABELS[status as ParentRegistrationStatus] ?? status;

export const ParentView = () => {
  const navigate = useNavigate();
  const { showError, clearFeedback } = useApiFeedbackStore();
  const { children, registrations, fetchChildren, fetchMyRegistrations, setActiveChild, submitRegistration, resubmitRegistration, loading } = useParentStore();
  
  const [isApplyModalOpen, setIsApplyModalOpen] = useState(false);
  const [isPendingModalOpen, setIsPendingModalOpen] = useState(false);
  const [isDeniedModalOpen, setIsDeniedModalOpen] = useState(false);
  const [activeLocalChild, setActiveLocalChild] = useState<ChildCard | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isResubmitting, setIsResubmitting] = useState(false);

  const [pendingUploadTarget, setPendingUploadTarget] = useState<keyof PendingUploads>("parentBirthCertificate");
  const [pendingUploads, setPendingUploads] = useState<PendingUploads>({
    parentBirthCertificate: null,
    governmentId: null,
    childBirthCertificate: null,
  });

  const [deniedUploads, setDeniedUploads] = useState<File[]>([]);
  const userId = useAuthStore((s) => s.user?.userId);
  const [deniedProfile, setDeniedProfile] = useState<DeniedProfileForm>({
    fname: "",
    lname: "",
    contact_num: "",
    address: "",
  });

  const [schoolYearFilter, setSchoolYearFilter] = useState("");
  // The notes are long; on phones they start collapsed (always open from md up).
  const [notesOpen, setNotesOpen] = useState(false);
  const [selectedPreviewName, setSelectedPreviewName] = useState("");
  const [selectedPreviewUrl, setSelectedPreviewUrl] = useState("");

  useEffect(() => {
    fetchChildren();
  }, [fetchChildren]);

  // ─── Build unified card list ─────────────────────────────────────────────────
  // Set of verified student IDs so we don't show duplicate cards
  const verifiedStudentIds = new Set(children.map((c) => c.student_id));

  // Convert registrations (PENDING / DENIED) into ChildCard entries
  const registrationCards: ChildCard[] = [];
  registrations.forEach((reg: ParentRegistrationEntry) => {
    // Only surface PENDING and DENIED — VERIFIED students already appear in children[]
    if (reg.status === "VERIFIED") return;

    reg.students.forEach(({ student }) => {
      // Skip if already shown via verified children
      if (verifiedStudentIds.has(student.student_id)) return;

      registrationCards.push({
        student_id: student.student_id,
        fname: student.fname,
        lname: student.lname,
        lrn_number: student.lrn_number,
        grade_level: student.grade_level ?? undefined,
        syear_start: student.syear_start,
        syear_end: student.syear_end,
        status: reg.status,
        date_submitted: reg.submitted_at,
        remarks: reg.remarks,
        missing_documents: reg.missing_documents ?? [],
        uploadedFiles: reg.files.map(({ file }) => ({
          name: file.file_name,
          url: file.file_path ? resolveMediaUrl(file.file_path) : undefined,
        })),
        pr_id: reg.pr_id,
      });
    });
  });

  // Verified/enrolled children mapped to ChildCard
  const verifiedCards: ChildCard[] = children.map((c) => ({
    ...c,
    status: c.status || "VERIFIED",
  }));

  // Final merged list: verified first (they come from getMyChildren), then pending/denied
  const allCards: ChildCard[] = [...verifiedCards, ...registrationCards];

  const schoolYearOptions = Array.from(
    new Set(
      allCards
        .filter((c) => c.syear_start && c.syear_end)
        .map((c) => `${c.syear_start}-${c.syear_end}`),
    ),
  ).sort((a, b) => b.localeCompare(a));
  const visibleCards = schoolYearFilter
    ? allCards.filter((c) => `${c.syear_start}-${c.syear_end}` === schoolYearFilter)
    : allCards;

  // ─── Helpers ─────────────────────────────────────────────────────────────────
  const getStatusBadgeColor = (status: string) => {
    switch (status) {
      case "VERIFIED":
      case "ENROLLED":
        return "text-[#4caf50] font-bold";
      case "PENDING":
        return "text-[#fbc02d] font-bold";
      case "NEEDS_REVISION":
        return "text-orange-600 font-bold";
      case "DENIED":
        return "text-[#d32f2f] font-bold";
      default:
        return "text-black font-bold";
    }
  };

  const isPendingFormValid = Boolean(
    pendingUploads.childBirthCertificate &&
      (pendingUploads.parentBirthCertificate || pendingUploads.governmentId)
  );

  // Resubmitting needs one new upload per document the reviewer marked
  // missing/invalid (none marked = no uploads needed), plus the profile fields.
  const requiredUploadCount = activeLocalChild?.missing_documents?.length ?? 0;
  const isDeniedFormValid = Boolean(
    deniedUploads.length >= requiredUploadCount &&
      deniedProfile.fname.trim() &&
      deniedProfile.lname.trim() &&
      deniedProfile.contact_num.trim() &&
      deniedProfile.address.trim()
  );

  // Prefill the editable profile fields whenever the denied modal opens.
  useEffect(() => {
    if (!isDeniedModalOpen || !userId) return;
    usersApi
      .getById(userId)
      .then((res) => {
        const u = res.data;
        setDeniedProfile({
          fname: u.fname ?? "",
          lname: u.lname ?? "",
          contact_num: u.contact_num ?? "",
          address: u.address ?? "",
        });
      })
      .catch(() => undefined);
  }, [isDeniedModalOpen, userId]);

  const resetPreview = () => {
    setSelectedPreviewName("");
    setSelectedPreviewUrl("");
  };

  const resetApplyForm = () => {
    setPendingUploads({
      parentBirthCertificate: null,
      governmentId: null,
      childBirthCertificate: null,
    });
    setPendingUploadTarget("parentBirthCertificate");
  };

  const openApplyModal = () => {
    setIsApplyModalOpen(true);
  };

  const handlePendingFileChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0] ?? null;
    if (!file) return;
    clearFeedback();
    const validation = validateFiles([file], {
      acceptedTypes: [".pdf", ".jpg", ".jpeg", ".png"],
      maxSizeMB: 5,
      label: "parent registration document",
    });
    if (!validation.valid) {
      showError(validation.error);
      event.target.value = "";
      return;
    }
    setPendingUploads((prev) => ({ ...prev, [pendingUploadTarget]: file }));
  };

  const handleDeniedFileChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files || []);
    if (files.length === 0) return;
    clearFeedback();
    
    const validation = validateFiles(files, {
      acceptedTypes: [".pdf", ".jpg", ".jpeg", ".png"],
      maxSizeMB: 5,
      label: "parent registration document",
    });
    
    if (!validation.valid) {
      showError(validation.error);
      event.target.value = "";
      return;
    }
    
    setDeniedUploads((prev) => [...prev, ...files]);
    event.target.value = ""; // Reset input to allow same file selection
  };

  const handleRemoveDeniedFile = (index: number) => {
    setDeniedUploads((prev) => prev.filter((_, i) => i !== index));
  };

  const handlePendingPreview = (doc: UploadedDoc) => {
    const previewUrl = doc.url || (doc.file ? URL.createObjectURL(doc.file) : "");
    setSelectedPreviewName(doc.name);
    setSelectedPreviewUrl(previewUrl);
  };

  const handleOpenPdf = (doc: UploadedDoc) => {
    const pdfUrl = doc.url || (doc.file ? URL.createObjectURL(doc.file) : "");
    if (pdfUrl) {
      window.open(pdfUrl, "_blank", "noopener,noreferrer");
    }
  };

  const handleSubmitRegistration = async (studentToRegister: Pick<StudentSearchResult, "student_id">) => {
    if (!isPendingFormValid) return;
    
    setIsSubmitting(true);
    try {
      const formData = new FormData();
      formData.append("student_ids", JSON.stringify([studentToRegister.student_id]));
      
      if (pendingUploads.parentBirthCertificate) {
        formData.append("attachments", pendingUploads.parentBirthCertificate);
      }
      if (pendingUploads.governmentId) {
        formData.append("attachments", pendingUploads.governmentId);
      }
      if (pendingUploads.childBirthCertificate) {
        formData.append("attachments", pendingUploads.childBirthCertificate);
      }

      await submitRegistration(formData);
      setIsApplyModalOpen(false);
      resetApplyForm();
    } catch (err: unknown) {
      // apiFetch already shows API errors; only cover failures it did not report.
      if (!wasFeedbackShown(err)) {
        showError(err instanceof Error && err.message ? err.message : "Failed to submit registration");
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleResubmitDenied = async () => {
    if (!isDeniedFormValid || !activeLocalChild) return;
    
    setIsResubmitting(true);
    try {
      const formData = new FormData();
      formData.append("student_ids", JSON.stringify([activeLocalChild.student_id]));
      formData.append("fname", deniedProfile.fname.trim());
      formData.append("lname", deniedProfile.lname.trim());
      formData.append("contact_num", deniedProfile.contact_num.trim());
      formData.append("address", deniedProfile.address.trim());

      deniedUploads.forEach((file) => {
        formData.append("attachments", file);
      });

      if (activeLocalChild.pr_id) {
        await resubmitRegistration(activeLocalChild.pr_id, formData);
      } else {
        await submitRegistration(formData);
      }
      
      setIsDeniedModalOpen(false);
      
      // Reset denied uploads
      setDeniedUploads([]);
    } catch (err: unknown) {
      if (!wasFeedbackShown(err)) {
        showError(err instanceof Error && err.message ? err.message : "Failed to resubmit registration");
      }
    } finally {
      setIsResubmitting(false);
    }
  };

  // Re-read the active card from the latest registrations so document links
  // (signed for 10 minutes) are the ones from the most recent fetch.
  const activeCard =
    allCards.find(
      (c) => c.pr_id === activeLocalChild?.pr_id && c.student_id === activeLocalChild?.student_id,
    ) ?? activeLocalChild;

  const handleChildCardClick = (card: ChildCard) => {
    setActiveLocalChild(card);
    if (card.pr_id) void fetchMyRegistrations();

    if (card.status === "VERIFIED" || card.status === "ENROLLED") {
      // Cast back to ParentChild shape for the store
      setActiveChild(card as ParentChild);
      navigate("/classschedule");
      return;
    }

    if (card.status === "PENDING") {
      resetPreview();
      setIsPendingModalOpen(true);
      return;
    }

    if (card.status === "DENIED" || card.status === "NEEDS_REVISION") {
      setIsDeniedModalOpen(true);
    }
  };

  return (
    <div className="min-h-screen bg-white">
      <NavbarParent />

      {/* Main Content */}
      <main className="px-4 py-6 sm:px-6 md:py-12">
        {/* Apply For Child Records Button */}
        <div className="mb-8 mt-2 flex justify-center md:mb-12 md:mt-4">
          <Button
            className="h-auto min-h-14 w-full max-w-sm rounded-md px-8 py-4 text-lg font-bold leading-tight tracking-wider text-white shadow hover:bg-green-600 flex flex-col items-center justify-center md:w-auto md:max-w-none md:py-6"
            style={{ backgroundColor: "#4eb862" }}
            onClick={openApplyModal}
          >
            <span>Apply For</span>
            <span>Child Records</span>
          </Button>
        </div>

        {/* Select a Child Section */}
        <div className="max-w-6xl mx-auto">
          <h1 className="mb-6 text-center text-3xl font-extrabold tracking-wide text-black md:mb-8 md:text-4xl">Select a Child</h1>

          {/* Important Notes */}
          <div className="mb-6 rounded-lg border border-amber-200 border-l-4 border-l-amber-500 bg-amber-50 p-4 sm:p-5 text-gray-800 md:mb-8">
            <button
              type="button"
              onClick={() => setNotesOpen((open) => !open)}
              aria-expanded={notesOpen}
              aria-controls="important-notes-list"
              className="flex min-h-11 w-full items-center gap-2 text-left md:pointer-events-none md:min-h-0"
            >
              <Info className="h-5 w-5 shrink-0 text-amber-600" aria-hidden="true" />
              <span className="flex-1 text-base sm:text-lg font-bold not-italic text-amber-950">Important Notes</span>
              <ChevronDown
                className={`h-5 w-5 shrink-0 text-amber-700 transition-transform md:hidden ${notesOpen ? "rotate-180" : ""}`}
                aria-hidden="true"
              />
            </button>
            <ul
              id="important-notes-list"
              className={`mt-3 space-y-2 text-sm sm:text-base list-disc pl-5 sm:pl-6 leading-relaxed text-amber-950 md:block ${notesOpen ? "" : "hidden"}`}
            >
              <li><strong>Verification required:</strong> Parents need to register their child first and wait for verification before accessing class schedules, grades, and library records.</li>
              <li><strong>Pending:</strong> You can select a child with a <strong>Pending</strong> registration status to view further details of your application.</li>
              <li><strong>Needs Revision:</strong> Select that child to see which documents to re-upload and resubmit.</li>
              <li><strong>Rejected:</strong> A rejected registration is <strong>final</strong> and cannot be resubmitted.</li>
              <li><strong>Email Updates:</strong> The Administrator or Class Adviser approves registrations. Updates are sent by email—if you do not see them, check your <strong>Spam or Junk</strong> folder.</li>
            </ul>
          </div>

          <div className="mb-6 flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-3">
            <label htmlFor="school-year-filter" className="font-semibold text-black">
              School Year:
            </label>
            <select
              id="school-year-filter"
              value={schoolYearFilter}
              onChange={(e) => setSchoolYearFilter(e.target.value)}
              className="min-h-11 w-full border border-black bg-white px-3 py-2 text-base text-black sm:w-auto"
            >
              <option value="">All school years</option>
              {schoolYearOptions.map((sy) => (
                <option key={sy} value={sy}>
                  {sy}
                </option>
              ))}
            </select>
          </div>

          {/* Child Cards Grid */}
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 md:gap-6 lg:grid-cols-3">
            {loading ? (
              <div className="col-span-full flex flex-col items-center justify-center py-12">
                <div className="animate-spin rounded-full h-12 w-12 border-4 border-gray-200 border-t-[#4eb862]"></div>
                <p className="mt-4 text-gray-600 font-medium">Fetching student data...</p>
              </div>
            ) : visibleCards.length === 0 ? (
              <div className="col-span-full text-center p-8 text-gray-500 italic border-2 border-dashed border-gray-300 rounded-lg">
                No child data found. Please apply for registration.
              </div>
            ) : visibleCards.map((card) => {
              const fullName = `${card.fname} ${card.lname}`;
              const status = card.status;
              
              return (
                <div
                  key={`${card.status}-${card.pr_id ?? card.student_id}`}
                  role="button"
                  tabIndex={0}
                  className="cursor-pointer break-words p-4 transition-transform hover:-translate-y-1 hover:shadow-lg active:bg-yellow-100 md:p-5"
                  style={{ border: "1px solid #000000", backgroundColor: "#ffffe0" }}
                  onClick={() => handleChildCardClick(card)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      handleChildCardClick(card);
                    }
                  }}
                >
                  {/* Child Name and Status Badge */}
                  <div className="mb-3 flex flex-col items-start gap-1 sm:flex-row sm:justify-between sm:gap-3 md:mb-4">
                    <h2 className="min-w-0 text-lg font-bold text-black sm:text-xl">{fullName}</h2>
                    <span
                      className={`shrink-0 text-sm tracking-wide uppercase ${getStatusBadgeColor(status)}`}
                    >
                      {statusLabel(status)}
                    </span>
                  </div>

                  {/* Child Details - Verified/Enrolled Status */}
                  {(status === "VERIFIED" || status === "ENROLLED") && (
                    <div className="text-sm space-y-1 text-black">
                      <p>
                        LRN: <span className="font-bold">{card.lrn_number || "—"}</span>
                      </p>
                      <p>
                        Grade Level &amp; Section:{" "}
                        <span className="font-bold">
                          {card.grade_level?.grade_level || "—"} - {card.section?.section_name || "—"}
                        </span>
                      </p>
                      <p>
                        School Year:{" "}
                        <span className="font-bold">
                          {card.syear_start || "—"} - {card.syear_end || "—"}
                        </span>
                      </p>
                      <p>
                        Class Adviser:{" "}
                        <span className="font-bold">
                          {card.section?.adviser ? `${card.section.adviser.fname} ${card.section.adviser.lname}` : "—"}
                        </span>
                      </p>
                    </div>
                  )}

                  {/* Child Details - Pending Status */}
                  {status === "PENDING" && (
                    <div className="text-sm space-y-1 text-black">
                      <p>
                        <span className="font-bold">Date Submitted:</span>{" "}
                        {card.date_submitted ? new Date(card.date_submitted).toLocaleDateString(undefined, { year: 'numeric', month: '2-digit', day: '2-digit' }) : "-"}
                      </p>
                      {card.remarks && (
                        <p>
                          <span className="font-bold">Remarks:</span>{" "}
                          {card.remarks}
                        </p>
                      )}
                    </div>
                  )}

                  {/* Child Details - Rejected / Needs Revision Status */}
                  {(status === "DENIED" || status === "NEEDS_REVISION") && (
                    <div className="text-sm space-y-1 text-black">
                      <p>
                        <span className="font-bold">Date Submitted:</span>{" "}
                        {card.date_submitted ? new Date(card.date_submitted).toLocaleDateString(undefined, { year: 'numeric', month: '2-digit', day: '2-digit' }) : "-"}
                      </p>
                      {card.remarks && (
                        <p>
                          <span className="font-bold">Remarks:</span>{" "}
                          {card.remarks}
                        </p>
                      )}
                      {status === "NEEDS_REVISION" && (card.missing_documents?.length ?? 0) > 0 && (
                        <p>
                          <span className="font-bold">Re-upload:</span>{" "}
                          {card.missing_documents!.map(missingDocumentLabel).join(", ")}
                        </p>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </main>

      {isApplyModalOpen && (
        <ApplyRegistrationModal
          isOpen={isApplyModalOpen}
          pendingUploads={pendingUploads}
          isFormValid={isPendingFormValid}
          onSetUploadTarget={setPendingUploadTarget}
          onPendingFileChange={handlePendingFileChange}
          onRemovePendingFile={(key) => setPendingUploads((prev) => ({ ...prev, [key]: null }))}
          onClose={() => {
            setIsApplyModalOpen(false);
            resetApplyForm();
          }}
          onSubmit={handleSubmitRegistration}
          isSubmitting={isSubmitting}
        />
      )}

      <PendingDetailsModal
        isOpen={isPendingModalOpen}
        child={activeCard?.status === "PENDING" ? {
          id: String(activeCard.student_id),
          name: `${activeCard.fname} ${activeCard.lname}`,
          status: "PENDING",
          dateSubmitted: activeCard.date_submitted
            ? new Date(activeCard.date_submitted).toLocaleDateString()
            : undefined,
          remarks: activeCard.remarks ?? undefined,
          uploadedFiles: activeCard.uploadedFiles,
        } : null}
        files={(activeCard?.uploadedFiles ?? []).map((doc) => ({ name: doc.name, url: doc.url }))}
        selectedPreviewName={selectedPreviewName}
        selectedPreviewUrl={selectedPreviewUrl}
        onPreview={handlePendingPreview}
        onOpenPdf={handleOpenPdf}
        onClose={() => {
          setIsPendingModalOpen(false);
          resetPreview();
        }}
      />

      <DeniedDetailsModal
        isOpen={isDeniedModalOpen}
        child={activeCard && (activeCard.status === "DENIED" || activeCard.status === "NEEDS_REVISION") ? {
          id: String(activeCard.student_id),
          name: `${activeCard.fname} ${activeCard.lname}`,
          status: activeCard.status,
          dateSubmitted: activeCard.date_submitted
            ? new Date(activeCard.date_submitted).toLocaleDateString()
            : undefined,
          remarks: activeCard.remarks ?? undefined,
          missingDocuments: activeCard.missing_documents,
          uploadedFiles: activeCard.uploadedFiles,
        } : null}
        deniedUploads={deniedUploads}
        isFormValid={isDeniedFormValid}
        onDeniedFileChange={handleDeniedFileChange}
        onRemoveDeniedFile={handleRemoveDeniedFile}
        onResubmit={handleResubmitDenied}
        onClose={() => setIsDeniedModalOpen(false)}
        isSubmitting={isResubmitting}
        profile={deniedProfile}
        onProfileChange={setDeniedProfile}
      />
    </div>
  );
}
