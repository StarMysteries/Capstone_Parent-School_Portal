import { useState, useMemo, useCallback } from 'react';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  fetchClasses,
  fetchSubjects,
  fetchStudents,
  fetchSections,
  fetchGradeLevels,
  fetchTeachers,
} from '@/Pages/principal-pages/services/api';
import {
  filterClasses,
  filterSubjects,
  filterStudents,
  getStudentCountByClass,
  getStudentsForClass,
} from '@/Pages/principal-pages/utils/filters';
import { REFERENCE_STALE_MS } from '@/lib/queryClient';
import { schoolKeys, invalidateSchoolData } from '@/lib/queryKeys.school';
import { useQueryErrorFeedback } from '@/lib/useQueryErrorFeedback';

const CLASS_LIMIT = 10;
const STUDENT_LIMIT = 100;
const SUBJECT_LIMIT = 100;
const EMPTY: never[] = [];

export const useClassData = () => {
  const queryClient = useQueryClient();
  const [classPage, setClassPage] = useState(1);
  const [subjectPage, setSubjectPage] = useState(1);
  const [studentParams, setStudentParams] = useState<{ page: number; classId?: number }>({ page: 1 });

  const classesQ = useQuery({
    queryKey: schoolKeys.principal.classes({ page: classPage, limit: CLASS_LIMIT }),
    queryFn: () => fetchClasses(classPage, CLASS_LIMIT),
    placeholderData: keepPreviousData,
  });
  const subjectsQ = useQuery({
    queryKey: schoolKeys.principal.subjects({ page: subjectPage, limit: SUBJECT_LIMIT }),
    queryFn: () => fetchSubjects(subjectPage, SUBJECT_LIMIT),
    placeholderData: keepPreviousData,
    staleTime: REFERENCE_STALE_MS,
  });
  const studentsQ = useQuery({
    queryKey: schoolKeys.principal.students({ ...studentParams, limit: STUDENT_LIMIT }),
    queryFn: () => fetchStudents(studentParams.page, STUDENT_LIMIT, studentParams.classId),
    placeholderData: keepPreviousData,
  });
  const sectionsQ = useQuery({
    queryKey: schoolKeys.principal.sections(),
    queryFn: fetchSections,
    staleTime: REFERENCE_STALE_MS,
  });
  const gradeLevelsQ = useQuery({
    queryKey: schoolKeys.principal.gradeLevels(),
    queryFn: fetchGradeLevels,
    staleTime: REFERENCE_STALE_MS,
  });
  const teachersQ = useQuery({
    queryKey: schoolKeys.principal.teachers(),
    queryFn: fetchTeachers,
    staleTime: REFERENCE_STALE_MS,
  });

  useQueryErrorFeedback(classesQ.error, 'Failed to load classes');
  useQueryErrorFeedback(subjectsQ.error, 'Failed to load subjects');
  useQueryErrorFeedback(studentsQ.error, 'Failed to load students');
  useQueryErrorFeedback(sectionsQ.error, 'Failed to load sections');
  useQueryErrorFeedback(gradeLevelsQ.error, 'Failed to load grade levels');
  useQueryErrorFeedback(teachersQ.error, 'Failed to load teachers');

  const classes = classesQ.data?.data ?? EMPTY;
  const subjects = subjectsQ.data?.data ?? EMPTY;
  const allStudents = studentsQ.data?.data ?? EMPTY;
  const sections = sectionsQ.data ?? EMPTY;
  const gradeLevels = gradeLevelsQ.data ?? EMPTY;
  const teachers = teachersQ.data ?? EMPTY;

  const classPagination = {
    page: classesQ.data?.pagination.page ?? classPage,
    limit: CLASS_LIMIT,
    total: classesQ.data?.pagination.total ?? 0,
  };
  const studentPagination = {
    page: studentsQ.data?.pagination.page ?? studentParams.page,
    limit: STUDENT_LIMIT,
    total: studentsQ.data?.pagination.total ?? 0,
  };
  const subjectPagination = {
    page: subjectsQ.data?.pagination.page ?? subjectPage,
    limit: SUBJECT_LIMIT,
    total: subjectsQ.data?.pagination.total ?? 0,
  };

  const studentCountByClass = useMemo(
    () => (Array.isArray(allStudents) ? getStudentCountByClass(allStudents) : {}),
    [allStudents]
  );

  // Changing the page/filter changes the query key; the query refetches by itself.
  const loadClasses = useCallback(async (page = 1) => setClassPage(page), []);
  const loadSubjects = useCallback(async (page = 1) => setSubjectPage(page), []);
  const loadStudents = useCallback(
    async (page = 1, classId?: number) => setStudentParams({ page, classId }),
    []
  );

  // Writes cross-affect classes, subjects, students, curriculums, so every reload over-invalidates.
  const reloadAll = () => invalidateSchoolData(queryClient).then(() => undefined);

  return {
    classes,
    subjects,
    allStudents,
    sections,
    gradeLevels,
    teachers,
    isLoadingClasses: classesQ.isFetching,
    isLoadingSubjects: subjectsQ.isFetching,
    isLoadingStudents: studentsQ.isFetching,
    isLoadingSections: sectionsQ.isFetching,
    isLoadingGradeLevels: gradeLevelsQ.isFetching,
    isLoadingTeachers: teachersQ.isFetching,
    studentCountByClass,
    classPagination,
    studentPagination,
    subjectPagination,
    filterClasses,
    filterSubjects,
    filterStudents,
    getStudentsForClass,
    loadClasses,
    loadStudents,
    loadSubjects,
    reloadClasses: reloadAll,
    reloadSubjects: reloadAll,
    reloadStudents: reloadAll,
    reloadSections: reloadAll,
  };
};
