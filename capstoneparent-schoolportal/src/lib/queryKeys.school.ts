import type { QueryClient } from "@tanstack/react-query";
import { useAuthStore } from "@/lib/store/authStore";

/** Prefixes touched by school-data writes (classes, subjects, students, grades, curriculums). */
const SCHOOL_PREFIXES = [
  "classes",
  "subjects",
  "students",
  "sections",
  "gradeLevels",
  "teachers",
  "curriculums",
  "grades",
  "parent",
] as const;

/** Over-invalidate: class/subject/curriculum/student/grade writes affect each other. */
export const invalidateSchoolData = (qc: QueryClient) =>
  Promise.all(SCHOOL_PREFIXES.map((p) => qc.invalidateQueries({ queryKey: [p] })));

/** Identity every user-scoped key must carry so cache never crosses users or roles. */
export const useUserScope = () => {
  const user = useAuthStore((s) => s.user);
  return { userId: user?.userId ?? null, role: user?.role ?? null };
};
export type UserScope = ReturnType<typeof useUserScope>;

export const schoolKeys = {
  principal: {
    classes: (p: { page: number; limit: number }) => ["classes", "principal", p] as const,
    allClasses: () => ["classes", "principal-all"] as const,
    classBreaks: (classId: number) => ["classes", "principal", "breaks", classId] as const,
    subjects: (p: { page: number; limit: number }) => ["subjects", "principal", p] as const,
    students: (p: { page: number; limit: number; classId?: number }) =>
      ["students", "principal", p] as const,
    sections: () => ["sections", "principal"] as const,
    gradeLevels: () => ["gradeLevels", "principal"] as const,
    teachers: () => ["teachers", "principal"] as const,
    curriculums: () => ["curriculums", "school-list"] as const,
  },
  teacher: {
    classes: (s: UserScope) => ["classes", "teacher", s] as const,
    subjects: (s: UserScope) => ["subjects", "teacher", s] as const,
    students: (s: UserScope, p: { classId?: number }) => ["students", "teacher", s, p] as const,
    sections: () => ["sections", "teacher"] as const,
    gradeLevels: () => ["gradeLevels", "teacher"] as const,
    quarterlyAverages: (s: UserScope, p: { classId: number }) =>
      ["grades", "teacher", "quarterly-averages", s, p] as const,
  },
  parent: {
    all: (s: UserScope) => ["parent", s] as const,
    children: (s: UserScope) => ["parent", s, "children"] as const,
    grades: (s: UserScope, p: Record<string, unknown>) => ["parent", s, "grades", p] as const,
    schedule: (s: UserScope, p: Record<string, unknown>) => ["parent", s, "schedule", p] as const,
    library: (s: UserScope, p: Record<string, unknown>) => ["parent", s, "library", p] as const,
  },
  announcements: {
    list: (p: Record<string, unknown>) => ["announcements", "public", p] as const,
  },
  events: {
    list: (p: Record<string, unknown>) => ["events", "public", p] as const,
  },
};
