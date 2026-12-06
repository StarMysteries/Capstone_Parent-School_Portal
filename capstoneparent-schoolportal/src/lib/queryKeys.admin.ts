import type { StudentListParams } from "@/lib/api/studentsApi";

/**
 * Admin query keys. Roots ("students", "sections", "subjects", "curriculums", "gradeLevels")
 * match queryKeys.school.ts so `invalidateSchoolData` over-invalidates across areas.
 */
export const adminKeys = {
  students: (params: StudentListParams) => ["students", "admin", params] as const,
  gradeLevels: () => ["gradeLevels", "admin"] as const,
  schoolYears: () => ["schoolYears", "admin"] as const,
  sections: () => ["sections", "admin"] as const,
  staff: () => ["staff", "admin"] as const,
  subjects: (archived: boolean) => ["subjects", "admin", { archived }] as const,
  curriculums: () => ["curriculums", "admin"] as const,
  parentRegistrations: (status: string) => ["parent-registrations", "admin", { status }] as const,
};

/** Root of every parent-registration query, for prefix invalidation. */
export const PARENT_REGISTRATIONS_ROOT = ["parent-registrations"] as const;
