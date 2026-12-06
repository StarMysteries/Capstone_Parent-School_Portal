import { apiFetch, bearerHeaders } from "./base";

export type CurriculumStatus = "ACTIVE" | "INACTIVE";

export interface Curriculum {
  curr_id: number;
  curr_name: string;
  curr_startyear: number;
  curr_endmonth: number | null;
  curr_endyear: number | null;
  curr_status: CurriculumStatus;
  classes_using: number;
  grade_level_subjects: Array<{
    gls_id: number;
    gl_id: number;
    subject_id: number;
    subject: { subject_id: number; name: string; deleted_at?: string | null };
  }>;
}

export interface CurriculumUpdate {
  curr_name?: string;
  curr_startyear?: number;
  curr_endmonth?: number | null;
  curr_endyear?: number | null;
  curr_status?: CurriculumStatus;
}

const jsonHeaders = () => ({ ...bearerHeaders(), "Content-Type": "application/json" });

export const curriculumsApi = {
  getAll: () =>
    apiFetch<{ data: Curriculum[] }>("/curriculums", { method: "GET", headers: bearerHeaders() }),

  create: (curr_name: string, curr_startyear: number) =>
    apiFetch<{ data: Curriculum }>("/curriculums", {
      method: "POST",
      successMessage: "Curriculum created successfully.",
      headers: jsonHeaders(),
      body: JSON.stringify({ curr_name, curr_startyear }),
    }),

  update: (id: number, body: CurriculumUpdate) =>
    apiFetch<{ data: Curriculum }>(`/curriculums/${id}`, {
      method: "PUT",
      successMessage: "Curriculum updated successfully.",
      headers: jsonHeaders(),
      body: JSON.stringify(body),
    }),

  remove: (id: number) =>
    apiFetch<void>(`/curriculums/${id}`, {
      method: "DELETE",
      successMessage: "Curriculum deleted successfully.",
      headers: bearerHeaders(),
    }),

  assignSubjects: (id: number, gradeLevelId: number, subjectIds: number[]) =>
    Promise.all(
      subjectIds.map((subjectId) =>
        apiFetch(`/curriculums/${id}/grade-levels/${gradeLevelId}`, {
          method: "POST",
          skipSuccessFeedback: true,
          headers: jsonHeaders(),
          body: JSON.stringify({ subject_id: subjectId }),
        }),
      ),
    ),

  unassignSubjects: (id: number, gradeLevelId: number, subjectIds: number[]) =>
    Promise.all(
      subjectIds.map((subjectId) =>
        apiFetch<void>(`/curriculums/${id}/grade-levels/${gradeLevelId}/subjects/${subjectId}`, {
          method: "DELETE",
          skipSuccessFeedback: true,
          headers: bearerHeaders(),
        }),
      ),
    ),
};
