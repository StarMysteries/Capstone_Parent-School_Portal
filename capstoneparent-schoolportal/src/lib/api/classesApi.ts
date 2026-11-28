import { apiFetch, bearerHeaders } from "./base";
import type { ImportSummaryResponse } from "@/lib/importSummary";

export interface Section {
  section_id: number;
  section_name: string;
}

export interface GradeLevelOption {
  gl_id: number;
  grade_level: string;
}

export interface ClassListItem {
  clist_id: number;
  gl_id: number;
  section_id: number;
  syear_start: number;
  syear_end: number;
  grade_level?: GradeLevelOption;
  section?: Section;
}

export interface GradeAuditEntry {
  audit_id: number;
  srecord_id: number;
  student_id: number;
  changed_by: number | null;
  source: "manual" | "import";
  old_values: Record<string, number | null>;
  new_values: Record<string, number | null>;
  reason: string | null;
  created_at: string;
  changed_by_user: { fname: string; lname: string } | null;
}

export const fetchGradeHistory = async (
  subjectId: number,
  studentId: number,
): Promise<GradeAuditEntry[]> => {
  const response = await apiFetch<{ data: GradeAuditEntry[] }>(
    `/classes/subjects/${subjectId}/students/${studentId}/grades/history`,
    {
      method: "GET",
      headers: bearerHeaders(),
    },
  );
  return response.data ?? [];
};

export const classesApi = {
  getAllClasses: async (page = 1, limit = 100) => {
    return apiFetch<{ data: ClassListItem[] }>("/classes?page=" + page + "&limit=" + limit, {
      method: "GET",
      headers: bearerHeaders(),
    });
  },

  getSections: async () => {
    return apiFetch<{ data: Section[] }>("/classes/sections/all", {
      method: "GET",
      headers: bearerHeaders(),
    });
  },

  createSection: async (name: string) => {
    return apiFetch<{ data: Section }>("/classes/sections", {
      method: "POST",
      successMessage: "Section added successfully.",
      headers: {
        ...bearerHeaders(),
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ section_name: name }),
    });
  },

  updateSection: async (id: number, name: string) => {
    return apiFetch<{ data: Section }>(`/classes/sections/${id}`, {
      method: "PUT",
      successMessage: "Section updated successfully.",
      headers: {
        ...bearerHeaders(),
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ section_name: name }),
    });
  },

  deleteSection: async (id: number) => {
    return apiFetch<void>(`/classes/sections/${id}`, {
      method: "DELETE",
      successMessage: "Section deleted successfully.",
      headers: bearerHeaders(),
    });
  },

  importStudents: async (classId: number, file: File) => {
    const formData = new FormData();
    formData.append("file", file);

    return apiFetch<ImportSummaryResponse>(
      `/classes/${classId}/import-students`,
      {
        method: "POST",
        successMessage: "Student list uploaded successfully.",
        headers: bearerHeaders(),
        body: formData,
      },
    );
  },
};
