import { X, Search, Loader2, Trash2 } from "lucide-react";
import type { PendingUploads } from "./parentModalTypes";
import { useState, useRef, useCallback, useEffect } from "react";
import { studentsApi } from "@/lib/api/studentsApi";
import { ApiError } from "@/lib/api/base";
import { FormInputError } from "../ui/FormInputError";
import type { StudentSearchResult } from "@/lib/api";
import { ActionConfirmationModal } from "../general/ActionConfirmationModal";

function useDebouncedCallback<T extends unknown[]>(
  fn: (...args: T) => void,
  delay: number,
) {
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );
  return useCallback(
    (...args: T) => {
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => fn(...args), delay);
    },
    [fn, delay],
  );
}

interface ApplyRegistrationModalProps {
  isOpen: boolean;
  pendingUploads: PendingUploads;
  isFormValid: boolean;
  onSetUploadTarget: (target: keyof PendingUploads) => void;
  onPendingFileChange: (event: React.ChangeEvent<HTMLInputElement>) => void;
  onRemovePendingFile: (key: keyof PendingUploads) => void;
  onClose: () => void;
  onSubmit: (student: StudentSearchResult) => void;
  isSubmitting?: boolean;
}

export const ApplyRegistrationModal = ({
  isOpen,
  pendingUploads,
  isFormValid,
  onSetUploadTarget,
  onPendingFileChange,
  onRemovePendingFile,
  onClose,
  onSubmit,
  isSubmitting = false,
}: ApplyRegistrationModalProps) => {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<StudentSearchResult[]>([]);
  const [showDropdown, setShowDropdown] = useState(false);
  const [isSearching, setIsSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const lastSearchedLrn = useRef<string | null>(null);
  const [foundStudent, setFoundStudent] = useState<StudentSearchResult | null>(null);
  const [submitAttempted, setSubmitAttempted] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);

  const doSearch = useCallback(async (lrn: string) => {
    if (lrn.length !== 12) {
      setResults([]);
      setIsSearching(false);
      setShowDropdown(false);
      setSearchError(null);
      return;
    }
    // Skip duplicate lookups (debounce + Enter) for the same LRN.
    if (lastSearchedLrn.current === lrn) return;
    lastSearchedLrn.current = lrn;
    setIsSearching(true);
    setShowDropdown(false);
    setSearchError(null);
    try {
      const json = await studentsApi.searchByLrn(lrn);
      if (lastSearchedLrn.current !== lrn) return;
      setResults(json.data);
      setShowDropdown(true);
    } catch (err) {
      if (lastSearchedLrn.current !== lrn) return;
      // Allow retrying the same LRN after a failure.
      lastSearchedLrn.current = null;
      setResults([]);
      setSearchError(
        err instanceof ApiError && /too many/i.test(err.message)
          ? err.message
          : "Could not search right now. Please try again.",
      );
      setShowDropdown(true);
    } finally {
      if (lastSearchedLrn.current === lrn || lastSearchedLrn.current === null) {
        setIsSearching(false);
      }
    }
  }, []);

  const debouncedSearch = useDebouncedCallback(doSearch, 300);

  const handleLrnInput = (raw: string) => {
    const value = raw.replace(/\D/g, "");
    setQuery(value);
    setShowDropdown(false);
    setSearchError(null);
    if (value !== lastSearchedLrn.current) lastSearchedLrn.current = null;
    if (value.length === 12) debouncedSearch(value);
    else {
      setResults([]);
      setShowDropdown(false);
    }
  };

  const handleLrnKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") {
      e.preventDefault();
      if (query.length === 12) doSearch(query);
    }
  };

  useEffect(() => {
    const close = () => setShowDropdown(false);
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);

  const resetSearch = () => {
    setFoundStudent(null);
    setQuery("");
    setResults([]);
    setShowDropdown(false);
    setSearchError(null);
    lastSearchedLrn.current = null;
  };

  useEffect(() => {
    if (!isOpen) setSubmitAttempted(false);
  }, [isOpen]);

  const uploadedCount = [
    pendingUploads.parentBirthCertificate,
    pendingUploads.governmentId,
    pendingUploads.childBirthCertificate,
  ].filter(Boolean).length;

  const getValidationError = (): string => {
    if (uploadedCount < 2) {
      return "Error: Please upload at least 2 files.";
    }
    if (!pendingUploads.childBirthCertificate) {
      return "Error: The child's birth certificate is required.";
    }
    if (!pendingUploads.parentBirthCertificate && !pendingUploads.governmentId) {
      return "Error: Please upload the parent's birth certificate or a government ID.";
    }
    return "";
  };

  // Shown once a file is partially uploaded, or after Submit was pressed while invalid.
  // Derived from current uploads, so it clears as soon as the form becomes valid.
  const validationError =
    !isFormValid && (submitAttempted || uploadedCount === 1) ? getValidationError() : "";

  const handleSubmitClick = () => {
    if (!isFormValid) {
      setSubmitAttempted(true);
      return;
    }
    setShowConfirm(true);
  };

  const handleSubmitConfirm = () => {
    setShowConfirm(false);
    if (foundStudent) onSubmit(foundStudent);
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 px-3 sm:px-4">
      <div className="w-full max-w-3xl max-h-[92dvh] rounded-xl p-4 sm:p-10 shadow-2xl overflow-y-auto" style={{ backgroundColor: "#FCF5CA" }}>
        <div className="flex items-start justify-between gap-2 mb-8">
          <h2 className="text-2xl sm:text-4xl font-bold text-black font-sans leading-tight">Apply for child records</h2>
          <button
            type="button"
            onClick={() => {
              resetSearch();
              onClose();
            }}
            className="inline-flex h-11 w-11 items-center justify-center text-red-600 transition-colors hover:text-red-700 shrink-0 sm:pt-1"
            aria-label="Close registration modal"
          >
            <X className="h-8 w-8 sm:h-10 sm:w-10" />
          </button>
        </div>

        {!foundStudent ? (
          <div className="space-y-6 py-4 flex flex-col items-center sm:min-h-[400px] justify-center">
            <h3 className="mb-4 text-2xl font-bold text-black">Enter Student LRN</h3>
            <div className="w-full max-w-lg relative text-left">
              <div
                className="relative flex-1"
                onMouseDown={(e) => e.stopPropagation()}
              >
                <Search className="absolute left-4 top-1/2 -translate-y-1/2 h-6 w-6 text-gray-400 pointer-events-none" />
                <input aria-label="Enter the full 12-digit LRN"
                  type="tel"
                  inputMode="numeric"
                  pattern="[0-9]{12}"
                  minLength={12}
                  maxLength={12}
                  placeholder="Enter the full 12-digit LRN"
                  value={query}
                  onChange={(e) => handleLrnInput(e.target.value)}
                  onKeyDown={handleLrnKeyDown}
                  onFocus={() => {
                    if (results.length > 0) setShowDropdown(true);
                  }}
                  className="w-full rounded-2xl border-2 border-gray-300 hover:border-gray-400 bg-white pl-12 sm:pl-14 pr-6 py-3 sm:py-4 text-base sm:text-xl focus:border-gray-900 focus:outline-none placeholder:text-gray-400 transition-colors"
                />
                {isSearching && (
                  <span className="absolute right-5 top-1/2 -translate-y-1/2 text-sm text-gray-400 animate-pulse select-none">
                    Searching…
                  </span>
                )}
              </div>

              {showDropdown && (
                <div
                  className="mt-3 w-full max-h-[240px] overflow-y-auto rounded-2xl border-2 border-gray-200 bg-white shadow-lg"
                  onMouseDown={(e) => e.stopPropagation()}
                >
                  {results.length > 0 ? (
                    results.map((student) => {
                      const isRegistrationVerified = student.is_verified;
                      const isDisabled = isRegistrationVerified;

                      return (
                        <button
                          key={student.student_id}
                          type="button"
                          disabled={isDisabled}
                          onClick={() => {
                            setFoundStudent(student);
                            setQuery("");
                            setShowDropdown(false);
                          }}
                          className={`w-full flex items-center justify-between px-5 py-3 text-left transition-colors ${
                            isDisabled
                              ? "opacity-40 cursor-not-allowed bg-gray-50"
                              : "hover:bg-green-50 cursor-pointer"
                          }`}
                        >
                          <div>
                            <p className="font-semibold text-gray-900">
                              LRN: {student.lrn_number}
                            </p>
                            <p className="text-sm text-gray-500">
                              {student.fname} {student.lname} ·{" "}
                              {student.grade_level.grade_level}
                            </p>
                          </div>
                          {isRegistrationVerified && (
                            <span className="text-xs text-red-600 font-bold italic">
                              Verified by a parent
                            </span>
                          )}
                        </button>
                      );
                    })
                  ) : (
                    <p className="px-5 py-4 text-sm text-gray-500 text-center">
                      {searchError ?? `No enrolled student found with LRN "${query}"`}
                    </p>
                  )}
                </div>
              )}
            </div>
          </div>
        ) : (
          <>
            <div className="flex flex-col sm:flex-row items-start sm:items-center gap-3 mb-8">
              <span className="text-xl sm:text-2xl text-black">Student name:</span>
              <div className="bg-white px-4 py-1 font-bold text-lg sm:text-xl w-full sm:w-auto sm:min-w-[200px] break-words text-left text-black shadow-sm">
                {foundStudent.fname} {foundStudent.lname}
              </div>
              <button
                type="button"
                onClick={resetSearch}
                className="min-h-11 px-4 py-2 text-sm font-bold text-white rounded shadow-sm transition-colors bg-blue-600 hover:bg-blue-700 ml-0 sm:ml-2"
              >
                Change Student
              </button>
            </div>

            <div className="text-xl sm:text-2xl mb-4 text-black">
              Uploaded Files:
            </div>

            <div className="grid grid-cols-1 md:grid-cols-[1.2fr_1fr] gap-8 mb-8">
              {/* Left Column */}
              <div className="text-[#C0392B] md:pl-8 text-base sm:text-lg">
                <div className="italic mb-2">Application Requirements:</div>
                <ul className="space-y-4">
                  <li className="flex gap-2">
                    <span>•</span>
                    <span className="italic font-bold">Parent's Birth Certificate</span>
                  </li>
                  <li className="flex gap-2">
                    <span>•</span>
                    <span>
                      <span className="italic font-bold">Government-issued ID</span> <span className="italic">if Parent's Birth Certificate is not available.</span>
                    </span>
                  </li>
                  <li className="flex gap-2">
                    <span>•</span>
                    <span className="italic font-bold">Child's Birth Certificate</span>
                  </li>
                </ul>
              </div>

              {/* Right Column */}
              <div>
                <p className="text-sm font-semibold italic text-gray-700 mb-2">Upload at least 2 files.</p>
                <label
                  htmlFor="required-files-upload"
                  onClick={() => {
                    let target: keyof PendingUploads = "parentBirthCertificate";
                    if (pendingUploads.parentBirthCertificate || pendingUploads.governmentId) {
                      if (!pendingUploads.childBirthCertificate) target = "childBirthCertificate";
                      else target = "governmentId";
                    }
                    onSetUploadTarget(target);
                  }}
                  className="flex items-center justify-between cursor-pointer min-h-11 px-4 py-2 font-bold mb-2 text-black shadow-sm"
                  style={{ backgroundColor: "var(--navbar-bg)" }}
                >
                  <span className="text-lg">File Upload</span>
                  <span className="text-3xl font-bold leading-none">+</span>
                </label>
                <input
                  id="required-files-upload"
                  type="file"
                  accept=".pdf,.jpg,.jpeg,.png"
                  className="hidden"
                  onChange={onPendingFileChange}
                />

                <div className="space-y-1">
                  {pendingUploads.parentBirthCertificate && (
                    <div className="flex min-w-0 justify-between items-center bg-white/70 px-2 py-1 shadow-sm">
                      <span className="text-sm text-black truncate min-w-0 pr-2">{pendingUploads.parentBirthCertificate.name}</span>
                      <button aria-label="Remove" type="button" onClick={() => onRemovePendingFile("parentBirthCertificate")} className="text-[#F87171] hover:text-[#EF4444] shrink-0 p-2">
                        <Trash2 className="w-5 h-5" />
                      </button>
                    </div>
                  )}
                  {pendingUploads.governmentId && (
                    <div className="flex min-w-0 justify-between items-center bg-white/70 px-2 py-1 shadow-sm">
                      <span className="text-sm text-black truncate min-w-0 pr-2">{pendingUploads.governmentId.name}</span>
                      <button aria-label="Remove" type="button" onClick={() => onRemovePendingFile("governmentId")} className="text-[#F87171] hover:text-[#EF4444] shrink-0 p-2">
                        <Trash2 className="w-5 h-5" />
                      </button>
                    </div>
                  )}
                  {pendingUploads.childBirthCertificate && (
                    <div className="flex min-w-0 justify-between items-center bg-white/70 px-2 py-1 shadow-sm">
                      <span className="text-sm text-black truncate min-w-0 pr-2">{pendingUploads.childBirthCertificate.name}</span>
                      <button aria-label="Remove" type="button" onClick={() => onRemovePendingFile("childBirthCertificate")} className="text-[#F87171] hover:text-[#EF4444] shrink-0 p-2">
                        <Trash2 className="w-5 h-5" />
                      </button>
                    </div>
                  )}
                </div>
              </div>
            </div>

            <div className="flex flex-col items-center mt-8 sm:mt-12 mb-4">
              {validationError && (
                <div className="mb-4">
                  <FormInputError message={validationError} />
                </div>
              )}
              <button
                type="button"
                onClick={handleSubmitClick}
                disabled={isSubmitting}
                className="w-full sm:w-auto px-6 sm:px-12 py-3 text-lg sm:text-xl font-bold text-white rounded-full disabled:opacity-50 disabled:cursor-not-allowed shadow-md flex items-center justify-center gap-2"
                style={{ backgroundColor: "var(--button-green)" }}
              >
                {isSubmitting ? (
                  <>
                    <Loader2 className="h-6 w-6 animate-spin" />
                    <span>Submitting...</span>
                  </>
                ) : (
                  "Submit"
                )}
              </button>
            </div>
          </>
        )}
      </div>

      <ActionConfirmationModal
        isOpen={showConfirm}
        onClose={() => setShowConfirm(false)}
        onConfirm={handleSubmitConfirm}
        title="Confirm Registration Application"
        message={`Are you sure you want to apply for registration for ${foundStudent?.fname} ${foundStudent?.lname}?`}
        confirmLabel="Submit Application"
        isLoading={isSubmitting}
      />
    </div>
  );
};
