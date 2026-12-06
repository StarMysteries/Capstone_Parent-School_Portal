import { useState, useMemo, useCallback } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  fetchClasses,
  fetchSubjects,
  fetchStudents,
  fetchSections,
  fetchGradeLevels,
} from '@/Pages/teacher-pages/services/api';
import {
  filterClasses,
  filterSubjects,
  filterStudents,
  getStudentCountByClass,
  getStudentsForClass,
} from '@/Pages/teacher-pages/utils/filters';
import { REFERENCE_STALE_MS } from '@/lib/queryClient';
import { schoolKeys, useUserScope } from '@/lib/queryKeys.school';

const EMPTY: never[] = [];

export const useClassData = () => {
  // User id + role in every user-scoped key, so one teacher's cache never serves another.
  const scope = useUserScope();
  const [studentClassId, setStudentClassId] = useState<number | undefined>();

  const classesQ = useQuery({
    queryKey: schoolKeys.teacher.classes(scope),
    queryFn: fetchClasses,
    enabled: scope.userId !== null,
  });
  const subjectsQ = useQuery({
    queryKey: schoolKeys.teacher.subjects(scope),
    queryFn: fetchSubjects,
    enabled: scope.userId !== null,
  });
  const studentsQ = useQuery({
    queryKey: schoolKeys.teacher.students(scope, { classId: studentClassId }),
    queryFn: () => fetchStudents(studentClassId),
    enabled: scope.userId !== null,
  });
  const sectionsQ = useQuery({
    queryKey: schoolKeys.teacher.sections(),
    queryFn: fetchSections,
    staleTime: REFERENCE_STALE_MS,
  });
  const gradeLevelsQ = useQuery({
    queryKey: schoolKeys.teacher.gradeLevels(),
    queryFn: fetchGradeLevels,
    staleTime: REFERENCE_STALE_MS,
  });

  const classes = classesQ.data ?? EMPTY;
  const subjects = subjectsQ.data ?? EMPTY;
  const allStudents = studentsQ.data ?? EMPTY;
  const sections = sectionsQ.data ?? EMPTY;
  const gradeLevels = gradeLevelsQ.data ?? EMPTY;

  const studentCountByClass = useMemo(() => getStudentCountByClass(allStudents), [allStudents]);

  // Changing the class changes the query key; the query refetches by itself.
  const loadStudents = useCallback(async (classId?: number) => setStudentClassId(classId), []);

  return {
    classes,
    subjects,
    sections,
    allStudents,
    gradeLevels,
    isLoadingClasses: classesQ.isFetching,
    isLoadingSubjects: subjectsQ.isFetching,
    isLoadingStudents: studentsQ.isFetching,
    isLoadingSections: sectionsQ.isFetching,
    isLoadingGradeLevels: gradeLevelsQ.isFetching,
    studentCountByClass,
    filterClasses,
    filterSubjects,
    filterStudents,
    getStudentsForClass,
    loadStudents,
    loadClasses: () => classesQ.refetch(),
  };
};
