import type { ClassItem, SubjectItem, Student, SubjectGrade, AttendanceRecord } from '@/Pages/teacher-pages/types';
import type { SectionItem } from '@/Pages/principal-pages/types';
import { apiFetch, bearerHeaders } from '@/lib/api/base';

// Raw backend payload shapes (only fields read here).
interface RawSubjectRecord {
  subject_name?: string;
  subject_record?: { subject_name?: string };
  q1_grade?: unknown;
  q2_grade?: unknown;
  q3_grade?: unknown;
  q4_grade?: unknown;
  avg_grade?: unknown;
  remarks?: string;
}

interface RawStudent {
  student_id: number;
  sex: string;
  gl_id: number;
  fname: string;
  lname: string;
  lrn_number: string;
  syear_start: number;
  syear_end: number;
  section_name?: string;
  grade_level?: { grade_level?: string };
  clist_id?: number | null;
  class_lists?: { clist_id?: number }[];
  subject_records?: RawSubjectRecord[];
  attendance_records?: AttendanceRecord[];
  finalAvgGrade?: number | string;
  remarks?: string;
}

interface RawClassList {
  clist_id: number;
  class_list?: {
    grade_level?: { grade_level?: string };
    section?: { section_name?: string };
    syear_start?: number;
    syear_end?: number;
  } | null;
}

interface RawClass extends ClassItem {
  curriculum_ref?: { curr_name?: string } | null;
  _count?: { students?: number };
}

interface RawSubject extends SubjectItem {
  students?: unknown[];
  class_lists?: RawClassList[];
}

const mapStudent = (item: RawStudent): Student => {
  const getNumericGrade = (value: unknown) => {
    if (value === null || value === undefined || value === '') {
      return null;
    }

    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  };

  const subjectRecords = (item.subject_records ?? []).map((record) => ({
    ...record,
    subject_name: record.subject_name ?? record.subject_record?.subject_name ?? '',
    q1_grade: getNumericGrade(record.q1_grade),
    q2_grade: getNumericGrade(record.q2_grade),
    q3_grade: getNumericGrade(record.q3_grade),
    q4_grade: getNumericGrade(record.q4_grade),
    avg_grade: getNumericGrade(record.avg_grade),
    remarks: record.remarks ?? '',
  }));

  const numericAverages = subjectRecords
    .map((record) => record.avg_grade)
    .filter((grade): grade is number => typeof grade === 'number' && Number.isFinite(grade));

  const computedFinalAverage = numericAverages.length > 0
    ? Math.round(
        (numericAverages.reduce((sum: number, grade: number) => sum + grade, 0) /
          numericAverages.length) *
          100,
      ) / 100
    : 'N/A';

  const computedRemarks =
    numericAverages.length > 0
      ? numericAverages.every((grade: number) => grade >= 75)
        ? 'PASSED'
        : 'FAILED'
      : 'N/A';

  return {
    ...item,
    name: `${item.fname} ${item.lname}`,
    lrn: item.lrn_number,
    schoolYear: `${item.syear_start} - ${item.syear_end}`,
    gradeSection: item.section_name
      ? `${item.grade_level?.grade_level || ''} - ${item.section_name}`
      : item.grade_level?.grade_level || '',
    clist_id: item.clist_id ?? item.class_lists?.[0]?.clist_id ?? null,
    subject_records: subjectRecords as unknown as SubjectGrade[],
    attendance_records: item.attendance_records ?? [],
    finalAvgGrade: item.finalAvgGrade ?? computedFinalAverage,
    remarks: item.remarks ?? computedRemarks,
  } as Student;
};

export const fetchClasses = async (): Promise<ClassItem[]> => {
  try {
    const response = await apiFetch<{ data: RawClass[] }>('/classes/teacher/list', {
      headers: bearerHeaders(),
    });
    return response.data.map(item => ({
      ...item,
      grade: item.grade_level?.grade_level,
      section_name: item.section?.section_name,
      curriculum_name: item.curriculum_ref?.curr_name,
      student_count: item._count?.students || 0
    }));
  } catch (error) {
    console.error('Error fetching classes:', error);
    throw error;
  }
};

export const fetchSubjects = async (): Promise<SubjectItem[]> => {
  try {
    const response = await apiFetch<{ data: RawSubject[] }>('/classes/subjects/teacher', {
      headers: bearerHeaders(),
    });
    return response.data.map((item) => {
      const firstClass = item.class_lists && item.class_lists.length > 0
        ? item.class_lists[0].class_list
        : null;

      return {
        ...item,
        studentCount: item.students?.length ?? 0,
        classListIds: (item.class_lists ?? [])
          .map((classListItem) => classListItem.clist_id)
          .filter((classListId: unknown) => Number.isFinite(classListId)),
        grade: firstClass?.grade_level?.grade_level || '',
        section: firstClass?.section?.section_name || '',
        syear_start: firstClass?.syear_start ?? undefined,
        syear_end: firstClass?.syear_end ?? undefined,
      };
    });
  } catch (error) {
    console.error('Error fetching subjects:', error);
    throw error;
  }
};

export const fetchStudents = async (clist_id?: number): Promise<Student[]> => {
  try {
    const searchParams = new URLSearchParams({ limit: '1000' });
    if (clist_id) {
      searchParams.set('clist_id', String(clist_id));
    }

    const endpoint = `/students?${searchParams.toString()}`;
    const response = await apiFetch<{ data: RawStudent[] }>(endpoint, {
      headers: bearerHeaders(),
    });
    return response.data.map(mapStudent);
  } catch (error) {
    console.error('Error fetching students:', error);
    throw error;
  }
};

export const fetchStudentById = async (studentId: number): Promise<Student> => {
  const response = await apiFetch<{ data: RawStudent }>(`/students/${studentId}`, {
    headers: bearerHeaders(),
  });
  return mapStudent(response.data);
};

export interface QuarterlyAverageRow {
  student_id: number;
  lrn_number: string;
  fname: string;
  lname: string;
  q1: number | null;
  q2: number | null;
  q3: number | null;
  q4: number | null;
}

export const fetchQuarterlyAverages = async (clist_id: number): Promise<QuarterlyAverageRow[]> => {
  const response = await apiFetch<{ data: QuarterlyAverageRow[] }>(
    `/classes/${clist_id}/quarterly-averages`,
    { headers: bearerHeaders() },
  );
  return response.data;
};

export const fetchSections = async (): Promise<SectionItem[]> => {
  try {
    const response = await apiFetch<{ data: { section_id: number; section_name: string; gl_id?: number | null }[] }>('/classes/sections/all', {
      headers: bearerHeaders(),
    });
    return response.data.map((item) => ({
      id: item.section_id,
      name: item.section_name,
      glId: item.gl_id ?? null,
    }));
  } catch (error) {
    console.error('Error fetching sections:', error);
    throw error;
  }
};

export const fetchGradeLevels = async (): Promise<{ id: number; name: string }[]> => {
  try {
    const response = await apiFetch<{ data: { gl_id: number; grade_level: string }[] }>('/classes/grade-levels/all', {
      headers: bearerHeaders(),
    });
    return response.data.map((item) => ({
      id: item.gl_id,
      name: item.grade_level,
    }));
  } catch (error) {
    console.error('Error fetching grade levels:', error);
    throw error;
  }
};
