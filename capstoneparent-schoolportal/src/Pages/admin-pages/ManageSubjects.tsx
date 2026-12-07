import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Archive, AlertTriangle, Loader2, Plus, Search } from "lucide-react";
import { RoleAwareNavbar } from "@/components/general/RoleAwareNavbar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { ActionConfirmationModal } from "@/components/general/ActionConfirmationModal";
import { CurriculumsPanel } from "@/components/admin/CurriculumsPanel";
import { subjectsApi, type ManagedSubject } from "@/lib/api/subjectsApi";
import { useApiFeedbackStore } from "@/lib/store/apiFeedbackStore";
import { adminKeys } from "@/lib/queryKeys.admin";
import { invalidateSchoolData } from "@/lib/queryKeys.school";
import { REFERENCE_STALE_MS } from "@/lib/queryClient";
import { useQueryErrorFeedback } from "@/lib/useQueryErrorFeedback";

const EMPTY_SUBJECTS: ManagedSubject[] = [];

export const ManageSubjects = () => {
  const showError = useApiFeedbackStore((state) => state.showError);
  const showSuccess = useApiFeedbackStore((state) => state.showSuccess);
  const queryClient = useQueryClient();
  const [newSubjectName, setNewSubjectName] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [subjectToArchive, setSubjectToArchive] = useState<ManagedSubject | null>(null);
  const [subjectToUnarchive, setSubjectToUnarchive] = useState<ManagedSubject | null>(null);
  const [activeTab, setActiveTab] = useState<"active" | "archived">("active");
  const [pageTab, setPageTab] = useState<"subjects" | "curriculums">("curriculums");
  const [showAddSubjectConfirm, setShowAddSubjectConfirm] = useState(false);

  const subjectsQuery = useQuery({
    queryKey: adminKeys.subjects(false),
    queryFn: () => subjectsApi.getAllSubjects(),
    staleTime: REFERENCE_STALE_MS,
  });
  const archivedQuery = useQuery({
    queryKey: adminKeys.subjects(true),
    queryFn: () => subjectsApi.getArchivedSubjects(),
    staleTime: REFERENCE_STALE_MS,
  });
  const gradeLevelsQuery = useQuery({
    queryKey: adminKeys.gradeLevels(),
    queryFn: () => subjectsApi.getGradeLevels(),
    staleTime: REFERENCE_STALE_MS,
  });
  const subjects = subjectsQuery.data?.data ?? EMPTY_SUBJECTS;
  const archivedSubjects = archivedQuery.data?.data ?? EMPTY_SUBJECTS;
  const gradeLevels = gradeLevelsQuery.data?.data ?? [];
  const isLoading =
    subjectsQuery.isFetching || archivedQuery.isFetching || gradeLevelsQuery.isFetching;
  useQueryErrorFeedback(
    subjectsQuery.error ?? archivedQuery.error ?? gradeLevelsQuery.error,
    "Failed to load subjects",
  );
  const loadData = () => invalidateSchoolData(queryClient);

  const libraryFilteredSubjects = useMemo(() => {
    const normalizedQuery = searchQuery.trim().toLowerCase();
    return subjects.filter((subject) => subject.name.toLowerCase().includes(normalizedQuery));
  }, [searchQuery, subjects]);

  const archivedFilteredSubjects = useMemo(() => {
    const normalizedQuery = searchQuery.trim().toLowerCase();
    return archivedSubjects.filter((subject) => subject.name.toLowerCase().includes(normalizedQuery));
  }, [searchQuery, archivedSubjects]);
  const hasActiveFilters = searchQuery.trim() !== "";

  const confirmCreateSubject = async () => {
    const trimmedName = newSubjectName.trim();
    if (!trimmedName) {
      showError("Subject name is required");
      return;
    }

    setIsSaving(true);
    try {
      await subjectsApi.createSubject(trimmedName);
      setNewSubjectName("");
      setShowAddSubjectConfirm(false);
      await loadData();
    } catch (error) {
      showError(error instanceof Error ? error.message : "Failed to add subject");
    } finally {
      setIsSaving(false);
    }
  };

  const handleCreateSubject = () => {
    const trimmedName = newSubjectName.trim();
    if (!trimmedName) {
      showError("Subject name is required");
      return;
    }
    setShowAddSubjectConfirm(true);
  };

  const handleArchiveSubject = (subject: ManagedSubject) => {
    setSubjectToArchive(subject);
  };

  const confirmArchive = async () => {
    if (!subjectToArchive) return;

    setIsSaving(true);
    try {
      await subjectsApi.archiveSubject(subjectToArchive.subject_id);
      setSubjectToArchive(null);
      await loadData();
    } catch (error) {
      showError(error instanceof Error ? error.message : "Failed to archive subject");
    } finally {
      setIsSaving(false);
    }
  };

  const confirmUnarchive = async () => {
    if (!subjectToUnarchive) return;

    setIsSaving(true);
    try {
      await subjectsApi.unarchiveSubject(subjectToUnarchive.subject_id);
      showSuccess(`${subjectToUnarchive.name} has been unarchived.`);
      setSubjectToUnarchive(null);
      await loadData();
    } catch (error) {
      showError(error instanceof Error ? error.message : "Failed to unarchive subject");
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#efefef]">
      <RoleAwareNavbar />

      <main className="mx-auto max-w-6xl px-4 pb-20 pt-10 sm:pt-12">
        <div className="mb-8 text-center">
          <h1 className="text-4xl font-semibold tracking-tight text-gray-900 sm:text-5xl">
            Manage Curriculums
          </h1>
          <p className="mt-3 text-base text-gray-600">
            Manage the subject library and the curriculums that decide which subjects each grade level has. New classes inherit the subjects of their curriculum.
          </p>
        </div>

        <div className="mb-6 flex justify-center gap-8 border-b border-gray-300">
          <button
            type="button"
            onClick={() => setPageTab("subjects")}
            className={`pb-3 text-sm font-semibold uppercase tracking-wide transition-colors ${
              pageTab === "subjects"
                ? "border-b-2 border-green-600 text-green-700"
                : "text-gray-500 hover:text-gray-700"
            }`}
          >
            Subjects
          </button>
          <button
            type="button"
            onClick={() => setPageTab("curriculums")}
            className={`pb-3 text-sm font-semibold uppercase tracking-wide transition-colors ${
              pageTab === "curriculums"
                ? "border-b-2 border-green-600 text-green-700"
                : "text-gray-500 hover:text-gray-700"
            }`}
          >
            Curriculums
          </button>
        </div>

        <section className="grid gap-6">
          {pageTab === "subjects" && (
          <div className="rounded-3xl border border-gray-200 bg-white/95 p-5 shadow-xl sm:p-6">
            <div className="flex flex-col gap-4">
              <div className="flex flex-col gap-3 sm:flex-row">
                <div className="relative flex-1">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-gray-400" />
                  <Input
                    value={searchQuery}
                    onChange={(event) => setSearchQuery(event.target.value)}
                    placeholder="Search subjects..."
                    className="h-12 bg-white pl-10"
                  />
                </div>
                <div className="flex flex-1 gap-2">
                  <Input
                    value={newSubjectName}
                    onChange={(event) => setNewSubjectName(event.target.value)}
                    placeholder="Add a new subject"
                    className="h-12 bg-white"
                  />
                  <Button
                    type="button"
                    onClick={handleCreateSubject}
                    disabled={isSaving}
                    className="h-12 bg-(--button-green) px-4 text-white hover:bg-green-700"
                  >
                    {isSaving ? <Loader2 className="h-5 w-5 animate-spin" /> : <Plus className="h-5 w-5" />}
                  </Button>
                  {hasActiveFilters ? (
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => {
                        setSearchQuery("");
                      }}
                      className="h-12 border-gray-300 text-gray-700 hover:bg-gray-100"
                    >
                      Clear Filters
                    </Button>
                  ) : null}
                </div>
              </div>

              <div className="flex gap-6 border-b border-gray-200">
                <button
                  type="button"
                  onClick={() => setActiveTab("active")}
                  className={`pb-3 text-sm font-semibold uppercase tracking-wide transition-colors ${
                    activeTab === "active"
                      ? "border-b-2 border-green-600 text-green-700"
                      : "text-gray-500 hover:text-gray-700"
                  }`}
                >
                  Active Subjects
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab("archived")}
                  className={`pb-3 text-sm font-semibold uppercase tracking-wide transition-colors ${
                    activeTab === "archived"
                      ? "border-b-2 border-amber-600 text-amber-700"
                      : "text-gray-500 hover:text-gray-700"
                  }`}
                >
                  Archived Subjects
                </button>
              </div>

              <div className="rounded-2xl border border-gray-200">
                <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-4 border-b border-gray-200 bg-gray-50 px-4 py-3 text-sm font-semibold uppercase tracking-wide text-gray-700">
                  <span>Subject Library</span>
                  <span>Actions</span>
                </div>

                {isLoading ? (
                  <div className="flex items-center justify-center gap-3 px-4 py-12 text-gray-500">
                    <Loader2 className="h-5 w-5 animate-spin" />
                    <span>Loading subjects...</span>
                  </div>
                ) : activeTab === "active" ? (
                  libraryFilteredSubjects.length > 0 ? (
                    <div className="divide-y divide-gray-200">
                      {libraryFilteredSubjects.map((subject) => {
                        const gradeLevelCount = new Set(subject.grade_levels.map((g) => g.gl_id)).size;
                        // Subjects in a curriculum cannot be archived (the backend enforces this too).
                        const locked = subject.grade_levels.length > 0;
                        return (
                        <div
                          key={subject.subject_id}
                          className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-4 px-4 py-3"
                        >
                          <div>
                            <p className="font-semibold text-gray-900">{subject.name}</p>
                            <p className="text-sm text-gray-500">
                              Assigned to {gradeLevelCount} grade level
                              {gradeLevelCount === 1 ? "" : "s"}
                              {locked && (
                                <span className="ml-2 font-semibold text-amber-600">
                                  · Assigned to a curriculum (Locked)
                                </span>
                              )}
                            </p>
                          </div>

                          {!locked && (
                          <Button
                            type="button"
                            variant="outline"
                            onClick={() => handleArchiveSubject(subject)}
                            disabled={isSaving}
                            className="border-amber-200 text-amber-600 hover:bg-amber-50 hover:text-amber-700"
                          >
                            <Archive className="mr-2 h-4 w-4" />
                            Archive
                          </Button>
                          )}
                        </div>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="px-4 py-12 text-center text-gray-500">
                      No active subjects match your search.
                    </div>
                  )
                ) : (
                  archivedFilteredSubjects.length > 0 ? (
                    <div className="divide-y divide-gray-200 bg-amber-50/30">
                      {archivedFilteredSubjects.map((subject) => (
                        <div
                          key={subject.subject_id}
                          className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-4 px-4 py-3"
                        >
                          <div>
                            <p className="font-semibold text-gray-900">{subject.name}</p>
                            <p className="text-sm text-gray-500">Archived</p>
                          </div>

                          <Button
                            type="button"
                            variant="outline"
                            onClick={() => setSubjectToUnarchive(subject)}
                            disabled={isSaving}
                            className="border-green-200 text-green-600 hover:bg-green-50 hover:text-green-700"
                          >
                            Unarchive
                          </Button>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="px-4 py-12 text-center text-gray-500">
                      No archived subjects match your search.
                    </div>
                  )
                )}
              </div>
            </div>
          </div>
          )}

          {pageTab === "curriculums" && (
            <CurriculumsPanel subjects={subjects} gradeLevels={gradeLevels} />
          )}
        </section>
      </main>

      <Modal
        isOpen={!!subjectToArchive}
        onClose={() => setSubjectToArchive(null)}
        isLoading={isSaving}
        title="Archive Subject"
      >
        <div className="flex flex-col gap-6">
          <div className="flex items-start gap-4 rounded-xl bg-amber-50 p-4 text-amber-800">
            <AlertTriangle className="h-6 w-6 shrink-0" />
            <div className="space-y-1">
              <p className="font-semibold">Are you sure?</p>
              <p className="text-sm leading-relaxed">
                Archiving <span className="font-bold underline">{subjectToArchive?.name}</span> will hide it from the library and current grade level assignments. This action is safer than deleting, but will still impact availability.
              </p>
            </div>
          </div>

          <div className="flex gap-3">
            <Button
              variant="outline"
              onClick={() => setSubjectToArchive(null)}
              disabled={isSaving}
              className="flex-1 h-12 border-gray-300 text-gray-700 hover:bg-gray-100"
            >
              Cancel
            </Button>
            <Button
              onClick={confirmArchive}
              disabled={isSaving}
              className="flex-1 h-12 bg-amber-600 text-white hover:bg-amber-700 shadow-lg shadow-amber-200"
            >
              {isSaving ? (
                <>
                  <Loader2 className="mr-2 h-5 w-5 animate-spin" />
                  Archiving...
                </>
              ) : (
                <>
                  <Archive className="mr-2 h-5 w-5" />
                  Confirm Archive
                </>
              )}
            </Button>
          </div>
        </div>
      </Modal>

      <Modal
        isOpen={showAddSubjectConfirm}
        onClose={() => setShowAddSubjectConfirm(false)}
        isLoading={isSaving}
        title="Confirm New Subject"
      >
        <div className="flex flex-col gap-6">
          <div className="flex items-start gap-4 rounded-xl bg-blue-50 p-4 text-blue-800">
            <div className="space-y-1">
              <p className="font-semibold">Add Subject</p>
              <p className="text-sm leading-relaxed">
                Are you sure you want to add <span className="font-bold underline">{newSubjectName.trim()}</span> to the subject library?
              </p>
            </div>
          </div>
          <div className="flex gap-3">
            <Button
              variant="outline"
              onClick={() => setShowAddSubjectConfirm(false)}
              disabled={isSaving}
              className="flex-1 h-12 border-gray-300 text-gray-700 hover:bg-gray-100"
            >
              Cancel
            </Button>
            <Button
              onClick={confirmCreateSubject}
              disabled={isSaving}
              className="flex-1 h-12 bg-(--button-green) text-white hover:bg-green-700 shadow-lg shadow-green-200"
            >
              {isSaving ? (
                <>
                  <Loader2 className="mr-2 h-5 w-5 animate-spin" />
                  Adding...
                </>
              ) : (
                "Confirm Add"
              )}
            </Button>
          </div>
        </div>
      </Modal>

      <ActionConfirmationModal
        isOpen={!!subjectToUnarchive}
        onClose={() => setSubjectToUnarchive(null)}
        onConfirm={confirmUnarchive}
        isLoading={isSaving}
        title="Unarchive Subject"
        message={`Unarchive ${subjectToUnarchive?.name ?? "this subject"}? It will return to the active subject library.`}
        confirmLabel="Confirm Unarchive"
      />
    </div>
  );
};
