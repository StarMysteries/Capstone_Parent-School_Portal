import type { DayCode } from '@/lib/subjectSchedule';

export interface SectionItem {
  id: number;
  name: string; // e.g., "Section A", "Section B"
  glId?: number | null; // null for legacy sections without a grade level
}

export interface GradeLevelItem {
  id: number;
  name: string;
}

export interface TeacherItem {
  id: number;
  fname: string;
  lname: string;
  name: string;
}

export interface ClassItem {
  id: number;
  grade: string;
  section: string;
  start_year: number;
  end_year: number;
  teacher_id?: number;
  teacher_name?: string; // Populated from join
  curriculum_id?: number;
  curriculum_name?: string;
  curriculum_status?: 'ACTIVE' | 'INACTIVE';
  has_grades?: boolean;
  student_count?: number;
}

export interface SubjectItem {
  id: number;
  name: string;
  grade: string;
  section: string;
  start_year: number;
  end_year: number;
  teacher_id?: number;
  teacher_name?: string; // Populated from join
  time_start: string | null;
  time_end: string | null;
  days: DayCode[];
}

export interface Student {
  id: number;
  classId: number | null;
  name: string;
  lrn: string;
}

export interface StudentLookupResult {
  id: number;
  name: string;
  lrn: string;
  grade: string;
  status: string;
}

export interface StudentAddSummary {
  replaced: number;
  added: number;
  unchanged: number;
  failed: number;
  totalProcessed: number;
  failures: {
    input: string;
    message: string;
  }[];
}

export interface PaginatedResponse<T> {
  data: T[];
  pagination: {
    total: number;
    page: number;
    limit: number;
    totalPages: number;
  };
}
