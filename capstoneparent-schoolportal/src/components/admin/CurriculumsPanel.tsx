import { useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2, Pencil, Plus, Search, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { ActionConfirmationModal } from "@/components/general/ActionConfirmationModal";
import { curriculumsApi, type Curriculum, type CurriculumStatus } from "@/lib/api/curriculumsApi";
import type { GradeLevelOption, ManagedSubject } from "@/lib/api/subjectsApi";
import { useApiFeedbackStore } from "@/lib/store/apiFeedbackStore";
import { adminKeys } from "@/lib/queryKeys.admin";
import { invalidateSchoolData } from "@/lib/queryKeys.school";
import { useQueryErrorFeedback } from "@/lib/useQueryErrorFeedback";

const EMPTY_CURRICULUMS: Curriculum[] = [];

const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

const FIELD = "h-12 w-full rounded-xl border border-gray-300 bg-white px-4 text-base text-gray-900 outline-none transition focus:border-green-600 disabled:cursor-not-allowed disabled:bg-gray-100";

const formatEnd = (c: Curriculum) =>
  c.curr_endmonth && c.curr_endyear ? `${MONTHS[c.curr_endmonth - 1]} ${c.curr_endyear}` : "Until further notice";

const FieldLabel = ({ title, hint, optional }: { title: string; hint: string; optional?: boolean }) => (
  <div className="mb-1">
    <p className="font-semibold text-gray-900">
      {title}
      {optional && (
        <span className="ml-2 rounded-full bg-gray-200 px-2 py-0.5 text-xs font-semibold uppercase text-gray-600">
          Optional
        </span>
      )}
    </p>
    <p className="text-sm text-gray-500">{hint}</p>
  </div>
);

interface Props {
  subjects: ManagedSubject[];
  gradeLevels: GradeLevelOption[];
}

export const CurriculumsPanel = ({ subjects, gradeLevels }: Props) => {
  const showError = useApiFeedbackStore((state) => state.showError);
  const showSuccess = useApiFeedbackStore((state) => state.showSuccess);
  const queryClient = useQueryClient();
  const curriculumsQuery = useQuery({
    queryKey: adminKeys.curriculums(),
    queryFn: () => curriculumsApi.getAll(),
  });
  const curriculums = curriculumsQuery.data?.data ?? EMPTY_CURRICULUMS;
  const isLoading = curriculumsQuery.isLoading;
  useQueryErrorFeedback(curriculumsQuery.error, "Failed to load curriculums");
  const [isSaving, setIsSaving] = useState(false);

  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [createName, setCreateName] = useState("");
  const [createStartYear, setCreateStartYear] = useState("");

  const [editing, setEditing] = useState<Curriculum | null>(null);
  const [editName, setEditName] = useState("");
  const [editStartYear, setEditStartYear] = useState("");
  const [editEndMonth, setEditEndMonth] = useState("");
  const [editEndYear, setEditEndYear] = useState("");
  const [editStatus, setEditStatus] = useState<CurriculumStatus>("ACTIVE");

  const [toDelete, setToDelete] = useState<Curriculum | null>(null);

  const [search, setSearch] = useState("");
  const [yearFilter, setYearFilter] = useState("");
  const [subjectSearch, setSubjectSearch] = useState("");

  const [managingId, setManagingId] = useState<number | null>(null);
  const [gradeLevelId, setGradeLevelId] = useState<number | null>(gradeLevels[0]?.gl_id ?? null);
  const [pendingAssign, setPendingAssign] = useState<number[]>([]);
  const [pendingUnassign, setPendingUnassign] = useState<number[]>([]);

  const load = () => invalidateSchoolData(queryClient);

  useEffect(() => {
    setGradeLevelId((current) => current ?? gradeLevels[0]?.gl_id ?? null);
  }, [gradeLevels]);

  useEffect(() => {
    setPendingAssign([]);
    setPendingUnassign([]);
    setSubjectSearch("");
  }, [managingId, gradeLevelId]);

  const run = async (action: () => Promise<unknown>, failure: string) => {
    setIsSaving(true);
    try {
      await action();
      await load();
      return true;
    } catch (error) {
      showError(error instanceof Error ? error.message : failure);
      // A bulk subject change can fail half-way; resync so the list shows what was saved.
      await load();
      return false;
    } finally {
      setIsSaving(false);
    }
  };

  const handleCreate = async () => {
    const ok = await run(
      () => curriculumsApi.create(createName.trim(), Number(createStartYear)),
      "Failed to create curriculum",
    );
    if (ok) {
      setIsCreateOpen(false);
      setCreateName("");
      setCreateStartYear("");
    }
  };

  const openEdit = (c: Curriculum) => {
    setEditing(c);
    setEditName(c.curr_name);
    setEditStartYear(String(c.curr_startyear));
    setEditEndMonth(c.curr_endmonth ? String(c.curr_endmonth) : "");
    setEditEndYear(c.curr_endyear ? String(c.curr_endyear) : "");
    setEditStatus(c.curr_status);
  };

  // Mirrors the server rule: Inactive needs an end month/year that has already been reached.
  const statusProblem = useMemo(() => {
    if (editStatus !== "INACTIVE") return null;
    if (!editEndMonth || !editEndYear) {
      return "Input an End Month and End Year first before setting this curriculum to Inactive.";
    }
    const now = new Date();
    if (Number(editEndYear) * 12 + Number(editEndMonth) > now.getFullYear() * 12 + now.getMonth() + 1) {
      return "This curriculum cannot be set to Inactive yet: today is before the selected End Month and End Year.";
    }
    return null;
  }, [editStatus, editEndMonth, editEndYear]);

  const endPairProblem = Boolean(editEndMonth) !== Boolean(editEndYear);
  const editInvalid =
    !editName.trim() || !editStartYear || endPairProblem || Boolean(statusProblem) ||
    (editEndYear !== "" && Number(editEndYear) < Number(editStartYear));

  const handleEdit = async () => {
    if (!editing) return;
    const inUse = editing.classes_using > 0;
    const ok = await run(
      () =>
        curriculumsApi.update(editing.curr_id, {
          ...(!inUse && { curr_name: editName.trim(), curr_startyear: Number(editStartYear) }),
          curr_endmonth: editEndMonth ? Number(editEndMonth) : null,
          curr_endyear: editEndYear ? Number(editEndYear) : null,
          curr_status: editStatus,
        }),
      "Failed to update curriculum",
    );
    if (ok) setEditing(null);
  };

  const handleDelete = async () => {
    if (!toDelete) return;
    const ok = await run(() => curriculumsApi.remove(toDelete.curr_id), "Failed to delete curriculum");
    if (ok) {
      if (managingId === toDelete.curr_id) setManagingId(null);
      setToDelete(null);
    }
  };

  const startYears = useMemo(
    () => [...new Set(curriculums.map((c) => c.curr_startyear))].sort((a, b) => b - a),
    [curriculums],
  );
  const visibleCurriculums = curriculums.filter(
    (c) =>
      (!yearFilter || c.curr_startyear === Number(yearFilter)) &&
      c.curr_name.toLowerCase().includes(search.trim().toLowerCase()),
  );
  const visibleSubjects = subjects.filter((s) =>
    s.name.toLowerCase().includes(subjectSearch.trim().toLowerCase()),
  );

  const managing = curriculums.find((c) => c.curr_id === managingId) ?? null;
  const assignedIds = new Set(
    managing?.grade_level_subjects.filter((g) => g.gl_id === gradeLevelId).map((g) => g.subject_id) ?? [],
  );
  const locked = (managing?.classes_using ?? 0) > 0;

  const toggle = (setter: (fn: (cur: number[]) => number[]) => void, id: number) =>
    setter((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]));

  const applySubjectChanges = async () => {
    if (!managing || !gradeLevelId) return;
    const ok = await run(async () => {
      await curriculumsApi.assignSubjects(managing.curr_id, gradeLevelId, pendingAssign);
      await curriculumsApi.unassignSubjects(managing.curr_id, gradeLevelId, pendingUnassign);
    }, "Failed to update subjects");
    if (ok) showSuccess("Curriculum subjects updated successfully.");
    setPendingAssign([]);
    setPendingUnassign([]);
  };

  return (
    <div className="rounded-3xl border border-gray-200 bg-white/95 p-5 shadow-xl sm:p-6">
      <div className="mb-5 flex items-center justify-between gap-3">
        <p className="text-sm text-gray-600">
          A curriculum fixes the subjects for each grade level. New classes get the subjects of the curriculum chosen for them.
        </p>
        <Button
          type="button"
          onClick={() => setIsCreateOpen(true)}
          className="h-11 shrink-0 bg-(--button-green) px-4 text-white hover:bg-green-700"
        >
          <Plus className="mr-2 h-4 w-4" />
          Create Curriculum
        </Button>
      </div>

      {isLoading ? (
        <div className="flex items-center justify-center gap-3 px-4 py-12 text-gray-500">
          <Loader2 className="h-5 w-5 animate-spin" />
          <span>Loading curriculums...</span>
        </div>
      ) : curriculums.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-gray-300 px-4 py-12 text-center text-gray-500">
          No curriculums yet. Create one to start assigning subjects to grade levels.
        </div>
      ) : (
        <div className="space-y-3">
          <div className="flex flex-col gap-3 sm:flex-row">
            <div className="relative flex-1">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
              <Input
                type="text"
                aria-label="Search curriculums"
                placeholder="Search curriculums..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="h-12 bg-white pl-10"
              />
            </div>
            <select
              aria-label="Filter by start year"
              value={yearFilter}
              onChange={(e) => setYearFilter(e.target.value)}
              className={`${FIELD} sm:w-48`}
            >
              <option value="">All Start Years</option>
              {startYears.map((year) => (
                <option key={year} value={year}>
                  {year}
                </option>
              ))}
            </select>
            {(search || yearFilter) && (
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setSearch("");
                  setYearFilter("");
                }}
                className="h-12 border-gray-300 text-gray-700"
              >
                Clear Filters
              </Button>
            )}
          </div>
          {visibleCurriculums.length === 0 && (
            <div className="rounded-2xl border border-dashed border-gray-300 px-4 py-8 text-center text-gray-500">
              No curriculums match your search or filter.
            </div>
          )}
          {visibleCurriculums.map((c) => {
            const inUse = c.classes_using > 0;
            const isManaging = c.curr_id === managingId;
            return (
              <div
                key={c.curr_id}
                className={`rounded-2xl border px-4 py-3 ${isManaging ? "border-green-300 bg-green-50/40" : "border-gray-200 bg-white"}`}
              >
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <p className="flex items-center gap-2 font-semibold text-gray-900">
                      {c.curr_name}
                      <span
                        className={`rounded-full px-2 py-0.5 text-xs font-bold uppercase ${
                          c.curr_status === "ACTIVE" ? "bg-green-100 text-green-700" : "bg-gray-200 text-gray-600"
                        }`}
                      >
                        {c.curr_status === "ACTIVE" ? "Active" : "Inactive"}
                      </span>
                    </p>
                    <p className="text-sm text-gray-500">
                      Starts {c.curr_startyear} · Ends {formatEnd(c)}
                      {inUse ? ` · Used by ${c.classes_using} class${c.classes_using === 1 ? "" : "es"} (locked)` : ""}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => setManagingId(isManaging ? null : c.curr_id)}
                      className="border-gray-300 text-gray-700 hover:bg-gray-100"
                    >
                      {isManaging ? "Hide Subjects" : inUse ? "View Subjects" : "Assign Subjects"}
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => openEdit(c)}
                      className="border-green-200 text-green-700 hover:bg-green-50"
                    >
                      <Pencil className="mr-2 h-4 w-4" />
                      Edit
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      disabled={inUse}
                      title={inUse ? "A class uses this curriculum" : undefined}
                      onClick={() => setToDelete(c)}
                      className="border-red-200 text-red-600 hover:bg-red-50 hover:text-red-700"
                    >
                      <Trash2 className="mr-2 h-4 w-4" />
                      Delete
                    </Button>
                  </div>
                </div>

                {isManaging && (
                  <div className="mt-4 border-t border-gray-200 pt-4">
                    {locked && (
                      <p className="mb-3 rounded-xl bg-amber-50 px-4 py-2 text-sm text-amber-800">
                        A class already uses this curriculum, so its subjects can no longer be changed.
                      </p>
                    )}
                    <select
                      value={gradeLevelId ?? ""}
                      onChange={(event) => setGradeLevelId(Number(event.target.value))}
                      className={`${FIELD} mb-3`}
                    >
                      {gradeLevels.map((g) => (
                        <option key={g.gl_id} value={g.gl_id}>
                          {g.grade_level}
                        </option>
                      ))}
                    </select>
                    <div className="relative mb-3">
                      <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
                      <Input
                        type="text"
                        aria-label="Search subjects"
                        placeholder="Search subjects..."
                        value={subjectSearch}
                        onChange={(e) => setSubjectSearch(e.target.value)}
                        className="h-12 bg-white pl-10"
                      />
                    </div>
                    <div className="max-h-96 space-y-2 overflow-y-auto">
                      {visibleSubjects.map((subject) => {
                        const assigned = assignedIds.has(subject.subject_id);
                        const list = assigned ? pendingUnassign : pendingAssign;
                        const selected = list.includes(subject.subject_id);
                        return (
                          <div
                            key={subject.subject_id}
                            className={`flex items-center justify-between gap-4 rounded-xl border px-4 py-2 ${
                              assigned && selected
                                ? "border-red-200 bg-red-50"
                                : assigned
                                  ? "border-green-200 bg-green-50"
                                  : selected
                                    ? "border-blue-200 bg-blue-50"
                                    : "border-gray-200 bg-white"
                            }`}
                          >
                            <div>
                              <p className="font-semibold text-gray-900">{subject.name}</p>
                              <p className="text-sm text-gray-500">
                                {assigned
                                  ? selected ? "Selected to remove" : "Included in this grade level"
                                  : selected ? "Selected to add" : "Not included"}
                              </p>
                            </div>
                            {!locked && (
                              <Button
                                type="button"
                                variant="outline"
                                disabled={isSaving}
                                onClick={() => toggle(assigned ? setPendingUnassign : setPendingAssign, subject.subject_id)}
                                className="border-gray-300 text-gray-700 hover:bg-gray-100"
                              >
                                {assigned ? (selected ? "Keep" : "Remove") : selected ? "Undo" : "Add"}
                              </Button>
                            )}
                          </div>
                        );
                      })}
                      {subjects.length === 0 && (
                        <p className="py-6 text-center text-gray-500">Add subjects in the Subjects tab first.</p>
                      )}
                      {subjects.length > 0 && visibleSubjects.length === 0 && (
                        <p className="py-6 text-center text-gray-500">No subjects match your search.</p>
                      )}
                    </div>
                    {!locked && (
                      <div className="mt-4 flex justify-end">
                        <Button
                          type="button"
                          onClick={() => void applySubjectChanges()}
                          disabled={isSaving || (pendingAssign.length === 0 && pendingUnassign.length === 0)}
                          className="bg-(--button-green) text-white hover:bg-green-700"
                        >
                          {isSaving ? <Loader2 className="h-5 w-5 animate-spin" /> : `Save (${pendingAssign.length} add, ${pendingUnassign.length} remove)`}
                        </Button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      <Modal isOpen={isCreateOpen} onClose={() => setIsCreateOpen(false)} isLoading={isSaving} title="Create Curriculum">
        <div className="flex flex-col gap-4">
          <div>
            <FieldLabel title="Curriculum Name" hint="The name shown when choosing a curriculum for a class." />
            <Input value={createName} disabled={isSaving} onChange={(e) => setCreateName(e.target.value.toUpperCase())} className="h-12 bg-white uppercase" />
          </div>
          <div>
            <FieldLabel title="Starting Year" hint="This field refers to what year the curriculum will start" />
            <Input
              type="number"
              min={2000}
              max={2100}
              value={createStartYear}
              disabled={isSaving}
              onChange={(e) => setCreateStartYear(e.target.value)}
              className="h-12 bg-white"
            />
          </div>
          <div className="flex gap-3">
            <Button variant="outline" onClick={() => setIsCreateOpen(false)} disabled={isSaving} className="h-12 flex-1 border-gray-300">
              Cancel
            </Button>
            <Button
              onClick={() => void handleCreate()}
              disabled={isSaving || !createName.trim() || !createStartYear}
              className="h-12 flex-1 bg-(--button-green) text-white hover:bg-green-700"
            >
              {isSaving ? <><Loader2 className="mr-2 h-5 w-5 animate-spin" />Creating...</> : "Create"}
            </Button>
          </div>
        </div>
      </Modal>

      <Modal isOpen={editing !== null} onClose={() => setEditing(null)} isLoading={isSaving} title="Edit Curriculum">
        <div className="flex flex-col gap-4">
          {editing && editing.classes_using > 0 && (
            <p className="rounded-xl bg-amber-50 px-4 py-2 text-sm text-amber-800">
              A class uses this curriculum, so only the end month, end year and status can be changed.
            </p>
          )}
          <div>
            <FieldLabel title="Curriculum Name" hint="The name shown when choosing a curriculum for a class." />
            <Input
              value={editName}
              disabled={isSaving || (editing?.classes_using ?? 0) > 0}
              onChange={(e) => setEditName(e.target.value)}
              className="h-12 bg-white"
            />
          </div>
          <div>
            <FieldLabel title="Starting Year" hint="This field refers to what year the curriculum will start" />
            <Input
              type="number"
              min={2000}
              max={2100}
              value={editStartYear}
              disabled={isSaving || (editing?.classes_using ?? 0) > 0}
              onChange={(e) => setEditStartYear(e.target.value)}
              className="h-12 bg-white"
            />
          </div>
          <div>
            <FieldLabel
              title="End Month"
              hint="This field refers to what month the curriculum will end"
              optional
            />
            <select value={editEndMonth} disabled={isSaving} onChange={(e) => setEditEndMonth(e.target.value)} className={FIELD}>
              <option value="">No end month</option>
              {MONTHS.map((month, index) => (
                <option key={month} value={index + 1}>
                  {month}
                </option>
              ))}
            </select>
          </div>
          <div>
            <FieldLabel title="End Year" hint="This field refers to what year the curriculum will end" optional />
            <Input
              type="number"
              min={2000}
              max={2100}
              value={editEndYear}
              disabled={isSaving}
              onChange={(e) => setEditEndYear(e.target.value)}
              className="h-12 bg-white"
            />
            <p className="mt-1 text-sm font-bold text-red-600">
              End Month and End Year are optional, unless you want to set the status to Inactive.
            </p>
          </div>
          <div>
            <FieldLabel title="Status" hint="Only Active curriculums can be chosen for new classes." />
            <select
              value={editStatus}
              disabled={isSaving}
              onChange={(e) => setEditStatus(e.target.value as CurriculumStatus)}
              className={FIELD}
            >
              <option value="ACTIVE">Active</option>
              <option value="INACTIVE">Inactive</option>
            </select>
          </div>
          {statusProblem && (
            <p role="alert" className="rounded-xl border border-red-300 bg-red-50 px-4 py-3 text-sm font-semibold text-red-700">
              {statusProblem}
            </p>
          )}
          {endPairProblem && (
            <p role="alert" className="rounded-xl border border-red-300 bg-red-50 px-4 py-3 text-sm font-semibold text-red-700">
              Set both End Month and End Year, or leave both empty.
            </p>
          )}
          {editEndYear !== "" && Number(editEndYear) < Number(editStartYear) && (
            <p role="alert" className="rounded-xl border border-red-300 bg-red-50 px-4 py-3 text-sm font-semibold text-red-700">
              End Year cannot be earlier than the Starting Year.
            </p>
          )}
          <div className="flex gap-3">
            <Button variant="outline" onClick={() => setEditing(null)} disabled={isSaving} className="h-12 flex-1 border-gray-300">
              Cancel
            </Button>
            <Button
              onClick={() => void handleEdit()}
              disabled={isSaving || editInvalid}
              className="h-12 flex-1 bg-(--button-green) text-white hover:bg-green-700"
            >
              {isSaving ? <><Loader2 className="mr-2 h-5 w-5 animate-spin" />Saving...</> : "Save Changes"}
            </Button>
          </div>
        </div>
      </Modal>

      <ActionConfirmationModal
        isOpen={toDelete !== null}
        onClose={() => setToDelete(null)}
        onConfirm={() => void handleDelete()}
        title="Delete Curriculum"
        message={`Delete "${toDelete?.curr_name ?? ""}" and all of its subject assignments? This cannot be undone.`}
        confirmVariant="destructive"
        isLoading={isSaving}
      />
    </div>
  );
};
