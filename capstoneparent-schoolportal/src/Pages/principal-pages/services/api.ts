import type {
  ClassItem,
  SubjectItem,
  Student,
  StudentLookupResult,
  SectionItem,
  TeacherItem,
  GradeLevelItem,
  PaginatedResponse,
} from '@/Pages/principal-pages/types';
import { apiFetch, bearerHeaders } from '@/lib/api/base';
import type { ClassBreak, DayCode } from '@/lib/subjectSchedule';

const API_BASE_URL = '';

// Raw backend payload shapes (only fields read here).
interface RawClassList {
  class_list?: {
    grade_level?: { grade_level?: string };
    section?: { section_name?: string };
    syear_start?: number;
    syear_end?: number;
  } | null;
}
interface RawPerson { user_id: number; fname: string; lname: string }
interface RawClass {
  clist_id: number;
  grade_level?: { grade_level?: string };
  section?: { section_name?: string };
  syear_start: number;
  syear_end: number;
  adviser?: RawPerson | null;
  curriculum?: number;
  curriculum_ref?: { curr_name?: string; curr_status?: 'ACTIVE' | 'INACTIVE' };
  has_grades?: boolean;
  _count?: { students?: number };
}
interface RawSubject {
  srecord_id: number;
  subject_name: string;
  class_lists?: RawClassList[];
  teacher?: RawPerson | null;
  time_start?: unknown;
  time_end?: unknown;
  days?: unknown;
}
interface RawStudent {
  student_id: number;
  clist_id?: number | null;
  fname: string;
  lname: string;
  lrn_number: string;
  grade_level?: { grade_level?: string };
  status: string;
}
interface RawPagination { total: number; page: number; limit: number; totalPages: number }

// ==================== API FUNCTIONS ====================

export const fetchClasses = async (page = 1, limit = 10): Promise<PaginatedResponse<ClassItem>> => {
  try {
    const result = await apiFetch<{ data: RawClass[]; pagination: RawPagination }>(
      `/classes?page=${page}&limit=${limit}`,
      { headers: bearerHeaders() }
    );
    
    // Map backend to frontend types
    const mappedData = result.data.map((item) => ({
      id: item.clist_id,
      grade: item.grade_level?.grade_level || 'Unknown',
      section: item.section?.section_name || 'No Section',
      start_year: item.syear_start,
      end_year: item.syear_end,
      teacher_id: item.adviser?.user_id,
      teacher_name: item.adviser ? `${item.adviser.fname} ${item.adviser.lname}` : undefined,
      curriculum_id: item.curriculum,
      curriculum_name: item.curriculum_ref?.curr_name,
      curriculum_status: item.curriculum_ref?.curr_status,
      has_grades: item.has_grades,
      student_count: item._count?.students || 0
    }));

    return {
      data: mappedData,
      pagination: result.pagination
    };
  } catch (error) {
    console.error('Error fetching classes:', error);
    throw error;
  }
};

// Times arrive as "HH:MM" and days as codes once a schedule is set, otherwise null / missing.
const scheduleFields = (item: { time_start?: unknown; time_end?: unknown; days?: unknown }) => ({
  time_start: typeof item.time_start === 'string' && /^\d\d:\d\d$/.test(item.time_start) ? item.time_start : null,
  time_end: typeof item.time_end === 'string' && /^\d\d:\d\d$/.test(item.time_end) ? item.time_end : null,
  days: Array.isArray(item.days) ? (item.days as DayCode[]) : [],
});

export const fetchSubjects = async (page = 1, limit = 100): Promise<PaginatedResponse<SubjectItem>> => {
  try {
    const result = await apiFetch<{ data: RawSubject[]; pagination: RawPagination }>(
      `/classes/subjects/all?page=${page}&limit=${limit}`,
      { headers: bearerHeaders() }
    );

    const mappedData = result.data.map((item) => {
      // Find class info if joined
      const firstClass = item.class_lists && item.class_lists.length > 0 ? item.class_lists[0].class_list : null;
      return {
        id: item.srecord_id,
        name: item.subject_name,
        grade: firstClass?.grade_level?.grade_level || 'N/A',
        section: firstClass?.section?.section_name || 'N/A',
        start_year: firstClass?.syear_start || 0,
        end_year: firstClass?.syear_end || 0,
        teacher_id: item.teacher?.user_id,
        teacher_name: item.teacher ? `${item.teacher.fname} ${item.teacher.lname}` : undefined,
        ...scheduleFields(item)
      };
    });

    return {
      data: mappedData,
      pagination: result.pagination
    };
  } catch (error) {
    console.error('Error fetching subjects:', error);
    throw error;
  }
};

export const fetchStudents = async (page = 1, limit = 100, classId?: number): Promise<PaginatedResponse<Student>> => {
  try {
    let url = `${API_BASE_URL}/students?page=${page}&limit=${limit}`;
    if (classId) url += `&clist_id=${classId}`;
    
    const result = await apiFetch<{ data: RawStudent[]; pagination: RawPagination }>(url, {
      headers: bearerHeaders()
    });

    const mappedData = result.data.map((item) => ({
      id: item.student_id,
      classId: item.clist_id ?? null,
      name: `${item.fname} ${item.lname}`,
      lrn: item.lrn_number
    }));

    return {
      data: mappedData,
      pagination: result.pagination
    };
  } catch (error) {
    console.error('Error fetching students:', error);
    throw error;
  }
};

export const lookupStudents = async (query: string, classId?: number): Promise<StudentLookupResult[]> => {
  try {
    const result = await apiFetch<{ data: RawStudent[] }>(
      `/students/lookup?q=${encodeURIComponent(query)}${classId ? `&clist_id=${classId}` : ''}`,
      { headers: bearerHeaders() }
    );

    return result.data.map((item) => ({
      id: item.student_id,
      name: `${item.fname} ${item.lname}`,
      lrn: item.lrn_number,
      grade: item.grade_level?.grade_level || 'Unknown',
      status: item.status,
    }));
  } catch (error) {
    console.error('Error searching students:', error);
    throw error;
  }
};

export const fetchSections = async (): Promise<SectionItem[]> => {
  try {
    const result = await apiFetch<{ data: { section_id: number; section_name: string; gl_id?: number | null }[] }>(
      '/classes/sections/all',
      { headers: bearerHeaders() }
    );
    return result.data.map((item) => ({
      id: item.section_id,
      name: item.section_name,
      glId: item.gl_id ?? null
    }));
  } catch (error) {
    console.error('Error fetching sections:', error);
    throw error;
  }
};

export const fetchGradeLevels = async (): Promise<GradeLevelItem[]> => {
  try {
    const result = await apiFetch<{ data: { gl_id: number; grade_level: string }[] }>(
      '/classes/grade-levels/all',
      { headers: bearerHeaders() }
    );
    return result.data.map((item) => ({
      id: item.gl_id,
      name: item.grade_level
    }));
  } catch (error) {
    console.error('Error fetching grade levels:', error);
    throw error;
  }
};

export const fetchTeachers = async (): Promise<TeacherItem[]> => {
  try {
    const result = await apiFetch<{ data: RawPerson[] }>(
      '/users?role=Teacher&status=Active&limit=1000',
      { headers: bearerHeaders() }
    );
    return result.data.map((item) => ({
      id: item.user_id,
      fname: item.fname,
      lname: item.lname,
      name: `${item.fname} ${item.lname}`
    }));
  } catch (error) {
    console.error('Error fetching teachers:', error);
    throw error;
  }
};

// ==================== MUTATIONS ====================

export const addClass = async (classData: {
  gl_id: number;
  section_id: number;
  class_adviser?: number;
  curriculum: number;
  syear_start: number;
  syear_end: number;
}): Promise<ClassItem> => {
  try {
    const result = await apiFetch<{ data: ClassItem }>(`/classes`, {
      method: 'POST',
      headers: { 
        ...bearerHeaders(),
        'Content-Type': 'application/json' 
      },
      successMessage: 'Class added successfully.',
      body: JSON.stringify(classData), 
    });
    return result.data;
  } catch (error) {
    console.error('Error adding class:', error);
    throw error;
  }
};

export const updateClass = async (
  classId: number,
  classData: {
    gl_id?: number;
    section_id?: number;
    class_adviser?: number;
    curriculum?: number;
    syear_start?: number;
    syear_end?: number;
  }
): Promise<ClassItem> => {
  try {
    const result = await apiFetch<{ data: ClassItem }>(`/classes/${classId}`, {
      method: 'PUT',
      headers: { 
        ...bearerHeaders(),
        'Content-Type': 'application/json' 
      },
      successMessage: 'Class updated successfully.',
      body: JSON.stringify(classData),
    });
    return result.data;
  } catch (error) {
    console.error('Error updating class:', error);
    throw error;
  }
};

export const assignTeacherToSubject = async (
  subjectId: number,
  teacherId: number
): Promise<SubjectItem> => {
  try {
    const result = await apiFetch<{ data: RawSubject }>(`/classes/subjects/${subjectId}/assign-teacher`, {
      method: 'PUT',
      headers: { 
        ...bearerHeaders(),
        'Content-Type': 'application/json' 
      },
      successMessage: 'Teacher assigned successfully.',
      body: JSON.stringify({ teacher_id: teacherId }),
    });
    const item = result.data;
    const firstClass = item.class_lists && item.class_lists.length > 0 ? item.class_lists[0].class_list : null;

    return {
      id: item.srecord_id,
      name: item.subject_name,
      grade: firstClass?.grade_level?.grade_level || 'N/A',
      section: firstClass?.section?.section_name || 'N/A',
      start_year: firstClass?.syear_start || 0,
      end_year: firstClass?.syear_end || 0,
      teacher_id: item.teacher?.user_id,
      teacher_name: item.teacher ? `${item.teacher.fname} ${item.teacher.lname}` : undefined,
      ...scheduleFields(item),
    };
  } catch (error) {
    console.error('Error assigning teacher:', error);
    throw error;
  }
};

export const setSubjectSchedule = async (
  subjectId: number,
  schedule: { time_start: string; time_end: string; days: DayCode[] },
  /** Batch saves: no per-subject toast; the caller reports the outcome. */
  quiet = false,
): Promise<void> => {
  await apiFetch<void>(`/classes/subjects/${subjectId}/schedule`, {
    method: 'PUT',
    headers: { ...bearerHeaders(), 'Content-Type': 'application/json' },
    ...(quiet ? { skipErrorFeedback: true, skipSuccessFeedback: true } : { successMessage: 'Schedule saved successfully.' }),
    body: JSON.stringify(schedule),
  });
};

/** Replaces all breaks of a class (empty array clears them). */
export const setClassBreaks = async (classId: number, breaks: ClassBreak[]): Promise<void> => {
  await apiFetch<void>(`/classes/${classId}/breaks`, {
    method: 'PUT',
    headers: { ...bearerHeaders(), 'Content-Type': 'application/json' },
    skipErrorFeedback: true,
    skipSuccessFeedback: true,
    body: JSON.stringify({ breaks }),
  });
};

export interface TeacherConflict {
  class_label: string;
  subject_name: string;
  time_start: string;
  time_end: string;
  days: DayCode[];
}

/** Teachers (by user_id) whose schedule overlaps this subject's, same school year only. */
export const getTeacherConflicts = async (subjectId: number): Promise<Record<string, TeacherConflict>> => {
  const res = await apiFetch<{ data: Record<string, TeacherConflict> }>(
    `/classes/subjects/${subjectId}/teacher-conflicts`,
    { headers: bearerHeaders(), skipErrorFeedback: true },
  );
  return res.data;
};

export const deleteClass = async (classId: number): Promise<void> => {
  await apiFetch<void>(`/classes/${classId}`, {
    method: 'DELETE',
    headers: bearerHeaders(),
    successMessage: 'Class deleted successfully.',
  });
};

export const removeSubject = async (subjectId: number): Promise<void> => {
  try {
    await apiFetch<void>(`/subjects/${subjectId}`, {
      method: 'DELETE',
      headers: bearerHeaders(),
      successMessage: 'Subject removed successfully.',
    });
  } catch (error) {
    console.error('Error removing subject:', error);
    throw error;
  }
};

export const addStudentToClass = async (
  classId: number,
  studentData: {
    student_id?: number;
    fname?: string;
    lname?: string;
    sex?: 'M' | 'F';
    lrn_number?: string;
  }
): Promise<Student> => {
  try {
    const result = await apiFetch<{ data: RawStudent }>(`/classes/${classId}/students`, {
      method: 'POST',
      headers: { 
        ...bearerHeaders(),
        'Content-Type': 'application/json' 
      },
      successMessage: 'Student added successfully.',
      body: JSON.stringify(studentData),
    });
    return {
      id: result.data.student_id,
      classId,
      name: `${result.data.fname} ${result.data.lname}`,
      lrn: result.data.lrn_number,
    };
  } catch (error) {
    console.error('Error adding student:', error);
    throw error;
  }
};

export const removeStudentFromClass = async (
  classId: number,
  studentId: number
): Promise<void> => {
  try {
    await apiFetch<void>(`/classes/${classId}/students/${studentId}`, {
      method: 'DELETE',
      headers: bearerHeaders(),
      successMessage: 'Student removed successfully.',
    });
  } catch (error) {
    console.error('Error removing student from class:', error);
    throw error;
  }
};

export const assignClassAdviser = async (
  classId: number,
  teacherId: number
): Promise<ClassItem> => {
  try {
    const result = await apiFetch<{ data: ClassItem }>(`/classes/${classId}`, {
      method: 'PUT',
      headers: { 
        ...bearerHeaders(),
        'Content-Type': 'application/json' 
      },
      successMessage: 'Class adviser assigned successfully.',
      body: JSON.stringify({ class_adviser: teacherId }),
    });
    return result.data;
  } catch (error) {
    console.error('Error assigning class adviser:', error);
    throw error;
  }
};
