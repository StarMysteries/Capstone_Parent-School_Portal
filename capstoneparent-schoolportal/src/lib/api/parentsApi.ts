import { apiFetch, bearerHeaders, resolveMediaUrl } from "./base";
import type { ApiData, PaginationMeta, ApiPaginatedData, ItemType } from "./types";
import type { ScheduledSubject } from "@/components/general/ClassScheduleTable";

export type ParentRegistrationStatus = "PENDING" | "VERIFIED" | "DENIED" | "NEEDS_REVISION";

/** Document flags a reviewer can mark when requesting a revision (keys match the backend). */
export const MISSING_DOCUMENT_OPTIONS = [
  { key: "PARENT_BIRTH_CERTIFICATE", label: "Parent's Birth Certificate" },
  { key: "GOVERNMENT_ID", label: "Government-issued ID" },
  { key: "CHILD_BIRTH_CERTIFICATE", label: "Child's Birth Certificate" },
] as const;
export type MissingDocumentKey = (typeof MISSING_DOCUMENT_OPTIONS)[number]["key"];

export const REGISTRATION_STATUS_LABELS: Record<ParentRegistrationStatus, string> = {
  PENDING: "Pending",
  VERIFIED: "Approved",
  NEEDS_REVISION: "Needs Revision",
  DENIED: "Rejected",
};

export const missingDocumentLabel = (key: string) =>
  MISSING_DOCUMENT_OPTIONS.find((o) => o.key === key)?.label ?? key;

export interface BackendParentRegistrationFile {
  file: {
    file_id: number;
    file_name: string;
    file_path: string | null;
  };
}

export interface BackendParentRegistrationStudent {
  student: {
    student_id: number;
    fname: string;
    lname: string;
    lrn_number: string;
    grade_level?: {
      gl_id?: number;
      grade_level: string;
    } | null;
  };
}

export interface BackendParentRegistration {
  pr_id: number;
  parent_id: number;
  status: ParentRegistrationStatus;
  remarks?: string | null;
  missing_documents?: string[];
  submitted_at: string;
  verified_at?: string | null;
  verified_by?: number | null;
  parent: {
    user_id: number;
    fname: string;
    lname: string;
    email: string;
    contact_num: string;
    address?: string | null;
  };
  students: BackendParentRegistrationStudent[];
  files: BackendParentRegistrationFile[];
  verifier?: {
    user_id: number;
    fname: string;
    lname: string;
  } | null;
}

export interface ParentRegistrationsResponse {
  data: BackendParentRegistration[];
  pagination: PaginationMeta;
}

export interface VerifyRegistrationPayload {
  status: "VERIFIED" | "NEEDS_REVISION" | "DENIED";
  remarks?: string;
  missing_documents?: MissingDocumentKey[];
}

export interface VerifyRegistrationOptions {
  skipSuccessFeedback?: boolean;
}

export interface ChildGradeRow {
  q1_grade?: number | null;
  q2_grade?: number | null;
  q3_grade?: number | null;
  q4_grade?: number | null;
  avg_grade?: number | null;
  remarks?: string | null;
  subject_record?: { subject_name?: string; subject?: { name?: string } };
}

export interface ChildAttendanceRow {
  month: string;
  school_days: number;
  days_present: number;
  days_absent: number;
}

export interface ChildSchedule {
  breaks?: { kind: "RECESS" | "LUNCH"; time_start: string; time_end: string }[];
  section?: { section_name?: string };
  subject_records?: { subject_record: ScheduledSubject }[];
}

export interface ChildLibraryRecord {
  mbr_id: number;
  borrowed_at: string;
  due_at: string;
  loan_status?: string;
  fine?: number | string | null;
  penalty_cost?: number | string | null;
  copy?: {
    copy_code: number;
    item_id: number;
    item?: { item_name?: string; item_type: ItemType };
  };
}

export interface ParentChild {
  student_id: number;
  fname: string;
  lname: string;
  lrn_number: string;
  status: string;
  grade_level?: {
    grade_level: string;
  };
  section?: {
    section_name: string;
  };
  syear_start?: number;
  syear_end?: number;
}

/** A single entry from the parent's own registration history */
export interface ParentRegistrationEntry {
  pr_id: number;
  status: ParentRegistrationStatus;
  remarks?: string | null;
  missing_documents?: string[];
  submitted_at: string;
  verified_at?: string | null;
  students: {
    student: {
      student_id: number;
      fname: string;
      lname: string;
      lrn_number: string;
      syear_start?: number;
      syear_end?: number;
      grade_level?: { grade_level: string } | null;
    };
  }[];
  files: {
    file: {
      file_id: number;
      file_name: string;
      file_path: string | null;
    };
  }[];
}

export const parentsApi = {
  getMyChildren() {
    return apiFetch<ApiData<ParentChild[]>>("/parents/my-children", {
      method: "GET",
      headers: bearerHeaders(),
    });
  },

  getMyRegistrations() {
    return apiFetch<ApiData<ParentRegistrationEntry[]>>("/parents/my-registrations", {
      method: "GET",
      headers: bearerHeaders(),
    });
  },

  submitRegistration(formData: FormData) {
    return apiFetch<ApiData<unknown>>("/parents/register", {
      method: "POST",
      headers: {
        ...bearerHeaders(),
        // Note: Do not set Content-Type for FormData, the browser will set it with the boundary
      },
      body: formData,
    });
  },

  resubmitRegistration(prId: number, formData: FormData) {
    return apiFetch<ApiData<unknown>>(`/parents/registrations/${prId}/resubmit`, {
      method: "PATCH",
      headers: {
        ...bearerHeaders(),
      },
      body: formData,
    });
  },

  getRegistrations(status?: ParentRegistrationStatus | "all") {
    const params = new URLSearchParams({
      page: "1",
      limit: "100",
    });

    if (status && status !== "all") {
      params.set("status", status);
    }

    return apiFetch<ParentRegistrationsResponse>(`/parents/registrations?${params.toString()}`, {
      method: "GET",
      headers: bearerHeaders(),
    });
  },

  getRegistrationById(id: number) {
    return apiFetch<ApiData<BackendParentRegistration>>(`/parents/registrations/${id}`, {
      method: "GET",
      headers: bearerHeaders(),
    });
  },

  revokeRegistration(id: number, remarks: string) {
    return apiFetch<ApiData<BackendParentRegistration>>(`/parents/registrations/${id}/revoke`, {
      method: "PATCH",
      skipSuccessFeedback: true,
      headers: {
        ...bearerHeaders(),
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ remarks }),
    });
  },

  verifyRegistration(
    id: number,
    payload: VerifyRegistrationPayload,
    options: VerifyRegistrationOptions = {},
  ) {
    return apiFetch<ApiData<BackendParentRegistration>>(`/parents/registrations/${id}/verify`, {
      method: "PATCH",
      skipSuccessFeedback: options.skipSuccessFeedback,
      headers: {
        ...bearerHeaders(),
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
    });
  },

  getChildGrades(studentId: number) {
    return apiFetch<ApiData<ChildGradeRow[]>>(`/parents/children/${studentId}/grades`, {
      method: "GET",
      headers: bearerHeaders(),
    });
  },

  getChildAttendance(studentId: number) {
    return apiFetch<ApiData<ChildAttendanceRow[]>>(`/parents/children/${studentId}/attendance`, {
      method: "GET",
      headers: bearerHeaders(),
    });
  },

  getChildSchedule(studentId: number) {
    return apiFetch<ApiData<ChildSchedule>>(`/parents/children/${studentId}/schedule`, {
      method: "GET",
      headers: bearerHeaders(),
    });
  },

  getChildLibraryRecords(studentId: number, params?: { page?: number; limit?: number }) {
    const query = new URLSearchParams();
    if (params?.page) query.append("page", String(params.page));
    if (params?.limit) query.append("limit", String(params.limit));

    return apiFetch<ApiPaginatedData<ChildLibraryRecord>>(`/parents/children/${studentId}/library?${query.toString()}`, {
      method: "GET",
      headers: bearerHeaders(),
    });
  },
};

export function normalizeRegistration(registration: BackendParentRegistration) {
  const parentName = `${registration.parent.fname} ${registration.parent.lname}`.trim();

  return {
    id: registration.pr_id,
    parentName,
    email: registration.parent.email,
    contactNumber: registration.parent.contact_num,
    address: registration.parent.address ?? "",
    studentNames: registration.students.map(({ student }) => {
      const fullName = `${student.fname} ${student.lname}`.trim();
      return student.lrn_number ? `${fullName} (${student.lrn_number})` : fullName;
    }),
    status: registration.status,
    submittedAt: registration.submitted_at,
    reviewerName: registration.verifier
      ? `${registration.verifier.fname} ${registration.verifier.lname}`.trim()
      : "",
    remarks: registration.remarks ?? "",
    missingDocuments: registration.missing_documents ?? [],
    uploadedFiles: registration.files.map(({ file }) => ({
      name: file.file_name,
      filePath: file.file_path ? resolveMediaUrl(file.file_path) : undefined,
    })),
  };
}
