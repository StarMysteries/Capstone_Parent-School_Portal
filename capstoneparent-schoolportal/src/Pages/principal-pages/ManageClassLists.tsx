import { curriculumsApi, type Curriculum } from '@/lib/api/curriculumsApi';
import type { ClassBreak, DayCode } from '@/lib/subjectSchedule';
import { getClassBreaks } from '@/lib/api/classBreaks';
import { useState, useMemo, useEffect, useRef } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { REFERENCE_STALE_MS } from '@/lib/queryClient';
import { schoolKeys } from '@/lib/queryKeys.school';
import { useQueryErrorFeedback } from '@/lib/useQueryErrorFeedback';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { FormInputError } from '@/components/ui/FormInputError';
import { Edit, X, ChevronDown, ChevronLeft, ChevronRight, Search } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useClassData } from '@/Pages/principal-pages/hooks/useClassData';
import {
  addClass,
  assignClassAdviser,
  assignTeacherToSubject,
  deleteClass,
  fetchClasses,
  removeStudentFromClass,
  setSubjectSchedule,
  setClassBreaks,
  updateClass,
} from '@/Pages/principal-pages/services/api';
import type { ClassItem, SubjectItem, Student } from '@/Pages/principal-pages/types';
import { NavbarPrincipal } from '@/components/principal/NavbarPrincipal';
import { Subjects } from '@/Pages/principal-pages/Subjects';
import { StudentList } from '@/Pages/principal-pages/StudentList';
import { StudentAddModal } from '@/Pages/principal-pages/StudentAddModal';
import { InlineAddSection } from '@/Pages/principal-pages/InlineAddSection';
import { ActionConfirmationModal } from '@/components/general/ActionConfirmationModal';
import { downloadStudentListTemplate, uploadStudentList } from '@/Pages/principal-pages/services/fileService';
import { downloadStudentList } from '@/lib/api/studentsApi';
import { useApiFeedbackStore } from '@/lib/store/apiFeedbackStore';

const MAX_SCHOOL_YEAR = 9998;
const EMPTY_CLASSES: ClassItem[] = [];
const EMPTY_BREAKS: ClassBreak[] = [];
const EMPTY_CURRICULUMS: Curriculum[] = [];

/** Start-year combobox: dropdown of current..current+10, manual typing allowed. */
function StartYearCombobox({
  value,
  onChange,
  disabled,
  invalid,
  className,
}: {
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  invalid?: boolean;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const ref = useRef<HTMLDivElement>(null);
  const thisYear = new Date().getFullYear();
  const years = Array.from({ length: 11 }, (_, i) => thisYear + i);

  useEffect(() => {
    const close = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, []);

  const pick = (year: number) => {
    onChange(String(year));
    setOpen(false);
    setActive(-1);
  };

  return (
    <div ref={ref} className="relative">
      <Input aria-label="School Year Start"
        type="text"
        inputMode="numeric"
        role="combobox"
        aria-expanded={open}
        aria-haspopup="listbox"
        aria-autocomplete="none"
        autoComplete="off"
        maxLength={4}
        placeholder="School Year Start"
        value={value}
        disabled={disabled}
        aria-invalid={invalid}
        className={`h-12 bg-white pr-10 ${className ?? ''}`}
        onFocus={() => setOpen(true)}
        onChange={(e) => {
          onChange(e.target.value.replace(/\D/g, ''));
          setActive(-1);
        }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') {
            e.preventDefault();
            setOpen(true);
            setActive((i) => Math.min(i + 1, years.length - 1));
          } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            setActive((i) => Math.max(i - 1, 0));
          } else if (e.key === 'Enter' && open && active >= 0) {
            e.preventDefault();
            pick(years[active]);
          } else if (e.key === 'Escape' || e.key === 'Tab') {
            setOpen(false);
          }
        }}
      />
      <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-500" />
      {open && !disabled && (
        <ul
          role="listbox"
          className="absolute left-0 right-0 top-full z-50 mt-1 max-h-48 overflow-y-auto rounded-md border bg-white py-1 font-semibold shadow-md"
        >
          {years.map((year, i) => (
            <li
              key={year}
              role="option"
              aria-selected={String(year) === value}
              className={`cursor-pointer px-3 py-2 hover:bg-gray-100 ${i === active ? 'bg-gray-100' : ''}`}
              onMouseDown={(e) => {
                e.preventDefault();
                pick(year);
              }}
            >
              {year}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Error message for an invalid start year, else ''. allowPast = unchanged existing year. */
const validateStartYear = (value: string, allowPast?: number) => {
  const minYear = new Date().getFullYear();
  if (!value) return 'Please select the school year start.';
  const n = Number(value);
  if (!/^\d{4}$/.test(value) || n > MAX_SCHOOL_YEAR) return 'Enter a valid 4-digit year.';
  if (n < minYear && n !== allowPast) return `School year start must be ${minYear} or later.`;
  return '';
};

export const ManageClassLists = () => {
  const showError = useApiFeedbackStore((state) => state.showError);
  const showSuccess = useApiFeedbackStore((state) => state.showSuccess);
  const [selectedClass, setSelectedClass] = useState<ClassItem | null>(null);
  const [isDownloadingStudentTemplate, setIsDownloadingStudentTemplate] = useState(false);
  const [isDownloadingStudentList, setIsDownloadingStudentList] = useState(false);
  
  // Filters
  const [gradeLevel, setGradeLevel] = useState('allgrades');
  const [section, setSection] = useState('all');
  const [year, setYear] = useState('all');

  // Modal states
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  const [editingClass, setEditingClass] = useState<ClassItem | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const [isAddStudentModalOpen, setIsAddStudentModalOpen] = useState(false);
  const [isAddConfirmOpen, setIsAddConfirmOpen] = useState(false);
  const [isEditConfirmOpen, setIsEditConfirmOpen] = useState(false);
  const [editStartYearError, setEditStartYearError] = useState('');
  const [isRemoveStudentConfirmOpen, setIsRemoveStudentConfirmOpen] = useState(false);
  const [studentToRemove, setStudentToRemove] = useState<Student | null>(null);

  // Form states for Add Class
  const [addFormData, setAddFormData] = useState({
    gradeLevel: '',
    section: '',
    schoolYearStart: '',
    schoolYearEnd: '',
    teacherId: '',
    curriculumId: '',
  });
  const [addFormErrors, setAddFormErrors] = useState<Record<string, string>>({});

  // Form states for Edit Class
  const [editFormData, setEditFormData] = useState({
    gradeLevel: '',
    section: '',
    schoolYearStart: '',
    schoolYearEnd: '',
    teacherId: '',
    curriculumId: '',
  });
  const [addTeacherSearchQuery, setAddTeacherSearchQuery] = useState('');
  const [editTeacherSearchQuery, setEditTeacherSearchQuery] = useState('');

  // Use custom hook for data management
  const queryClient = useQueryClient();
  const {
    classes,
    subjects,
    allStudents,
    sections,
    gradeLevels,
    teachers,
    isLoadingClasses,
    isLoadingSubjects,
    isLoadingStudents,
    isLoadingSections,
    isLoadingGradeLevels,
    isLoadingTeachers,
    classPagination,
    loadClasses,
    loadStudents,
    filterClasses,
    reloadClasses,
    reloadSubjects,
    reloadSections,
  } = useClassData();

  const selectedClassId = selectedClass?.id;
  const { data: classBreaks = EMPTY_BREAKS, error: breaksError } = useQuery({
    queryKey: schoolKeys.principal.classBreaks(selectedClassId ?? 0),
    queryFn: () => getClassBreaks(selectedClassId!),
    enabled: selectedClassId !== undefined,
  });
  useQueryErrorFeedback(breaksError, 'Failed to load recess and lunch');

  // The class list is paginated, so load every class to know which advisers are taken.
  const { data: allClasses = EMPTY_CLASSES, error: allClassesError } = useQuery({
    queryKey: schoolKeys.principal.allClasses(),
    queryFn: async () => {
      const all: ClassItem[] = [];
      for (let page = 1; ; page++) {
        const result = await fetchClasses(page, 100);
        all.push(...result.data);
        if (page >= result.pagination.totalPages) break;
      }
      return all;
    },
  });

  // Class an adviser already owns in a school year (ignoring the class being edited).
  const getAssignedClassLabel = (teacherId: number, startYear: string, excludeClassId?: number) => {
    const owned = allClasses.find(
      (c) =>
        c.teacher_id === teacherId &&
        String(c.start_year) === startYear &&
        c.id !== excludeClassId,
    );
    return owned ? `${owned.grade} - ${owned.section}` : null;
  };

  // Sections offered for a grade level: that grade's sections plus legacy
  // sections without a grade (unless a graded section already uses the name).
  const getSectionsForGrade = (gradeName: string) => {
    const grade = gradeLevels.find((item) => item.name === gradeName);
    if (!grade) return [];
    const graded = sections.filter((sec) => sec.glId === grade.id);
    const gradedNames = new Set(graded.map((sec) => sec.name));
    const legacy = sections.filter(
      (sec) => (sec.glId === null || sec.glId === undefined) && !gradedNames.has(sec.name),
    );
    return [...graded, ...legacy];
  };

  const findSectionForGrade = (gradeName: string, sectionName: string) =>
    getSectionsForGrade(gradeName).find((sec) => sec.name === sectionName);

  const uniqueSectionNames = Array.from(new Set(sections.map((sec) => sec.name)));

  // Apply filters
  const filteredClasses = useMemo(
    () => filterClasses(classes, gradeLevel, section, year),
    [filterClasses, classes, gradeLevel, section, year]
  );
  const hasActiveClassFilters =
    gradeLevel !== 'allgrades' || section !== 'all' || year !== 'all';

  const handleClearClassFilters = () => {
    setGradeLevel('allgrades');
    setSection('all');
    setYear('all');
  };

  const rankedTeachersForEditModal = useMemo(() => {
    const query = editTeacherSearchQuery.trim().toLowerCase();

    if (!query) {
      return teachers.slice(0, 8);
    }

    const queryTokens = query.split(/\s+/).filter(Boolean);

    const scoreTeacher = (teacher: typeof teachers[number]) => {
      const fname = teacher.fname.toLowerCase();
      const lname = teacher.lname.toLowerCase();
      const fullName = `${fname} ${lname}`;

      let score = 0;

      if (fullName === query) score += 1000;
      if (`${lname}, ${fname}` === query) score += 950;
      if (fullName.startsWith(query)) score += 500;
      if (fname.startsWith(query) || lname.startsWith(query)) score += 400;
      if (fullName.includes(query)) score += 250;

      queryTokens.forEach((token) => {
        if (fname === token || lname === token) score += 180;
        else if (fname.startsWith(token) || lname.startsWith(token)) score += 120;
        else if (fname.includes(token) || lname.includes(token)) score += 70;
      });

      return score;
    };

    return teachers
      .map((teacher) => ({ teacher, score: scoreTeacher(teacher) }))
      .filter(({ score }) => score > 0)
      .sort((a, b) => b.score - a.score || a.teacher.name.localeCompare(b.teacher.name))
      .slice(0, 8)
      .map(({ teacher }) => teacher);
  }, [editTeacherSearchQuery, teachers]);

  const rankedTeachersForAddModal = useMemo(() => {
    const query = addTeacherSearchQuery.trim().toLowerCase();

    if (!query) {
      return teachers.slice(0, 8);
    }

    const queryTokens = query.split(/\s+/).filter(Boolean);

    const scoreTeacher = (teacher: typeof teachers[number]) => {
      const fname = teacher.fname.toLowerCase();
      const lname = teacher.lname.toLowerCase();
      const fullName = `${fname} ${lname}`;

      let score = 0;

      if (fullName === query) score += 1000;
      if (`${lname}, ${fname}` === query) score += 950;
      if (fullName.startsWith(query)) score += 500;
      if (fname.startsWith(query) || lname.startsWith(query)) score += 400;
      if (fullName.includes(query)) score += 250;

      queryTokens.forEach((token) => {
        if (fname === token || lname === token) score += 180;
        else if (fname.startsWith(token) || lname.startsWith(token)) score += 120;
        else if (fname.includes(token) || lname.includes(token)) score += 70;
      });

      return score;
    };

    return teachers
      .map((teacher) => ({ teacher, score: scoreTeacher(teacher) }))
      .filter(({ score }) => score > 0)
      .sort((a, b) => b.score - a.score || a.teacher.name.localeCompare(b.teacher.name))
      .slice(0, 8)
      .map(({ teacher }) => teacher);
  }, [addTeacherSearchQuery, teachers]);

  const addSectionsForGrade = getSectionsForGrade(addFormData.gradeLevel);

  const buildTeacherListKey = (teacherId: number, index: number) => `${teacherId}-${index}`;

  // Generate unique school years from existing classes
  const schoolYears = useMemo(() => {
    const yearsSet = new Set<string>();
    classes.forEach(c => {
      yearsSet.add(`${c.start_year}-${c.end_year}`);
    });
    return Array.from(yearsSet).sort().reverse();
  }, [classes]);

  // Get subjects for selected class
  const classSubjects = useMemo(() => {
    if (!selectedClass) return [];
    return subjects.filter(
      (subject) =>
        subject.grade === selectedClass.grade &&
        subject.section === selectedClass.section &&
        subject.start_year === selectedClass.start_year &&
        subject.end_year === selectedClass.end_year
    );
  }, [selectedClass, subjects]);

  // Get students for selected class
  const classStudents = useMemo(() => {
    if (!selectedClass) return [];
    return allStudents.filter((student) => student.classId === selectedClass.id);
  }, [selectedClass, allStudents]);

  // Handle opening Add Class modal
  const { data: curriculums = EMPTY_CURRICULUMS, error: curriculumsError } = useQuery({
    queryKey: schoolKeys.principal.curriculums(),
    queryFn: async () => (await curriculumsApi.getAll()).data,
    staleTime: REFERENCE_STALE_MS,
  });

  useQueryErrorFeedback(allClassesError, 'Failed to load classes');
  useQueryErrorFeedback(curriculumsError, 'Failed to load curriculums');

  const activeCurriculums = curriculums.filter((c) => c.curr_status === 'ACTIVE');
  // Editing keeps the class's current curriculum selectable even if it was made inactive since.
  const editCurriculumOptions = curriculums.filter(
    (c) => c.curr_status === 'ACTIVE' || c.curr_id.toString() === editFormData.curriculumId,
  );

  const renderCurriculumItems = (options: Curriculum[]) =>
    options.length === 0 ? (
      <div className="px-3 py-2 text-sm text-gray-500">There are currently no active curriculums</div>
    ) : (
      options.map((c) => (
        <SelectItem key={c.curr_id} value={c.curr_id.toString()} className="hover:underline">
          {c.curr_name}
        </SelectItem>
      ))
    );

  const handleOpenAddModal = () => {
    setAddFormData({
      gradeLevel: '',
      section: '',
      schoolYearStart: '',
      schoolYearEnd: '',
      teacherId: '',
      curriculumId: '',
    });
    setAddFormErrors({});
    setAddTeacherSearchQuery('');
    setIsAddModalOpen(true);
  };

  // Handle opening Edit Class modal
  const handleEditClass = (classItem: ClassItem, e: React.MouseEvent) => {
    e.stopPropagation();
    setEditingClass(classItem);
    setEditStartYearError('');
    setEditFormData({
      gradeLevel: classItem.grade,
      section: classItem.section,
      schoolYearStart: classItem.start_year.toString(),
      schoolYearEnd: classItem.end_year.toString(),
      teacherId: classItem.teacher_id?.toString() || '',
      curriculumId: classItem.curriculum_id?.toString() || '',
    });
    setEditTeacherSearchQuery(classItem.teacher_name || '');
    setIsEditModalOpen(true);
  };

  // Handle Add Class submission
  // Curriculums can change in another tab, so read them from the server, not the page-load copy.
  const refreshCurriculums = async () => {
    try {
      return await queryClient.fetchQuery({
        queryKey: schoolKeys.principal.curriculums(),
        queryFn: async () => (await curriculumsApi.getAll()).data,
        staleTime: 0,
      });
    } catch (error) {
      console.error('Failed to refresh curriculums:', error);
      return curriculums;
    }
  };

  useEffect(() => {
    if (isAddModalOpen) void refreshCurriculums();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAddModalOpen, addFormData.curriculumId, addFormData.gradeLevel]);

  const handleAddClass = async () => {
    const errors: Record<string, string> = {};
    const selectedGradeLevel = gradeLevels.find((item) => item.name === addFormData.gradeLevel);
    const selectedSection = findSectionForGrade(addFormData.gradeLevel, addFormData.section);
    const selectedTeacherId = addFormData.teacherId ? parseInt(addFormData.teacherId, 10) : undefined;

    if (!selectedGradeLevel) errors.gradeLevel = 'Please select a valid grade level.';
    if (!selectedSection) {
      errors.section = getSectionsForGrade(addFormData.gradeLevel).length
        ? 'Please select a valid section.'
        : 'No sections available for this grade level';
    }
    const startYearError = validateStartYear(addFormData.schoolYearStart);
    if (startYearError) errors.schoolYearStart = startYearError;
    if (!addFormData.schoolYearEnd) errors.schoolYearEnd = 'Please select the school year end.';
    if (
      addFormData.schoolYearStart &&
      addFormData.schoolYearEnd &&
      parseInt(addFormData.schoolYearEnd, 10) <= parseInt(addFormData.schoolYearStart, 10)
    ) {
      errors.schoolYearEnd = 'School year end must be later than the start year.';
    }
    if (!selectedTeacherId) errors.teacherId = 'Please choose a class adviser.';
    if (!addFormData.curriculumId) {
      errors.curriculumId = 'Please select a curriculum.';
    } else {
      const latest = (await refreshCurriculums()).find(
        (c) => c.curr_id.toString() === addFormData.curriculumId,
      );
      if (!latest || latest.curr_status !== 'ACTIVE') {
        errors.curriculumId = 'This curriculum is no longer active. Please choose another one.';
      } else if (
        selectedGradeLevel &&
        !latest.grade_level_subjects.some((g) => g.gl_id === selectedGradeLevel.id && !g.subject.deleted_at)
      ) {
        errors.curriculumId = `Class creation is not possible: ${latest.curr_name} has no subjects assigned to ${addFormData.gradeLevel}.`;
      }
    }

    if (Object.keys(errors).length > 0) {
      setAddFormErrors(errors);
      return;
    }

    setAddFormErrors({});
    setIsAddConfirmOpen(true);
  };

  const handleAddClassConfirm = async () => {
    setIsAddConfirmOpen(false);
    const selectedGradeLevel = gradeLevels.find((item) => item.name === addFormData.gradeLevel);
    const selectedSection = findSectionForGrade(addFormData.gradeLevel, addFormData.section);
    const selectedTeacherId = addFormData.teacherId ? parseInt(addFormData.teacherId, 10) : undefined;

    setIsSubmitting(true);
    try {
      await addClass({
        gl_id: selectedGradeLevel!.id,
        section_id: selectedSection!.id,
        class_adviser: selectedTeacherId!,
        curriculum: parseInt(addFormData.curriculumId, 10),
        syear_start: parseInt(addFormData.schoolYearStart, 10),
        syear_end: parseInt(addFormData.schoolYearEnd, 10),
      });
      
      await Promise.all([reloadClasses(), reloadSubjects()]);
      setIsAddModalOpen(false);
    } catch (error) {
      console.error('Failed to add class:', error);
    } finally {
      setIsSubmitting(false);
    }
  };

  // Handle Edit Class submission
  const handleSaveChanges = () => {
    if (!editingClass) return;
    const startYearError = validateStartYear(editFormData.schoolYearStart, editingClass.start_year);
    if (startYearError) {
      setEditStartYearError(startYearError);
      return;
    }
    setIsEditConfirmOpen(true);
  };

  const handleEditClassConfirm = async () => {
    setIsEditConfirmOpen(false);
    if (!editingClass) return;

    const selectedGradeLevel = gradeLevels.find((item) => item.name === editFormData.gradeLevel);
    const selectedSection = findSectionForGrade(editFormData.gradeLevel, editFormData.section);
    const selectedTeacherId = editFormData.teacherId ? parseInt(editFormData.teacherId, 10) : undefined;

    setIsSubmitting(true);
    try {
      await updateClass(editingClass.id, {
        gl_id: selectedGradeLevel?.id,
        section_id: selectedSection?.id,
        class_adviser: selectedTeacherId,
        curriculum: editFormData.curriculumId ? parseInt(editFormData.curriculumId, 10) : undefined,
        syear_start: parseInt(editFormData.schoolYearStart, 10),
        syear_end: parseInt(editFormData.schoolYearEnd, 10),
      });
      
      await reloadClasses();
      setIsEditModalOpen(false);
    } catch (error) {
      console.error('Failed to update class:', error);
    } finally {
      setIsSubmitting(false);
    }
  };

  // Handler functions for subjects and students
  const handleAssignTeacher = (subject: SubjectItem, teacherId: number) =>
    handleAssignSubjectTeacher(subject, teacherId);

  const handleRemoveStudent = (student: Student) => {
    if (!selectedClass) return;
    setStudentToRemove(student);
    setIsRemoveStudentConfirmOpen(true);
  };

  const handleRemoveStudentConfirm = async () => {
    if (!selectedClass || !studentToRemove) return;

    setIsSubmitting(true);
    try {
      await removeStudentFromClass(selectedClass.id, studentToRemove.id);
      await Promise.all([
        reloadClasses(),
        loadStudents(1, selectedClass.id),
      ]);
    } catch (error) {
      console.error('Failed to remove student:', error);
    } finally {
      setIsRemoveStudentConfirmOpen(false);
      setIsSubmitting(false);
      setStudentToRemove(null);
    }
  };

  const [isDeleteClassConfirmOpen, setIsDeleteClassConfirmOpen] = useState(false);

  const handleDeleteClassConfirm = async () => {
    if (!selectedClass) return;
    setIsSubmitting(true);
    try {
      await deleteClass(selectedClass.id);
      setSelectedClass(null);
      await Promise.all([reloadClasses(), reloadSubjects()]);
    } catch (error) {
      console.error('Failed to delete class:', error);
    } finally {
      setIsDeleteClassConfirmOpen(false);
      setIsSubmitting(false);
    }
  };

  const handleOpenAddStudentModal = () => {
    setIsAddStudentModalOpen(true);
  };

  const selectedEditTeacher = teachers.find(
    (teacher) => teacher.id.toString() === editFormData.teacherId
  );
  const selectedAddTeacher = teachers.find(
    (teacher) => teacher.id.toString() === addFormData.teacherId
  );
  const isDetailView = selectedClass !== null;

  // A class needs at least one subject from the chosen curriculum for its grade level.
  const addGradeLevelId = gradeLevels.find((item) => item.name === addFormData.gradeLevel)?.id;
  const addCurriculum = curriculums.find((c) => c.curr_id.toString() === addFormData.curriculumId);
  const addCurriculumHasNoSubjects =
    !!addCurriculum &&
    addGradeLevelId !== undefined &&
    !addCurriculum.grade_level_subjects.some(
      (g) => g.gl_id === addGradeLevelId && !g.subject.deleted_at,
    );
  const isEditLocked = editingClass?.curriculum_status === 'INACTIVE';

  // The adviser list depends on the school year, so every other field must be set first.
  const addAdviserReady =
    !!addFormData.gradeLevel &&
    !!addFormData.section &&
    addFormData.schoolYearStart.length === 4 &&
    !!addFormData.schoolYearEnd &&
    !!addFormData.curriculumId;
  const editAdviserReady =
    !!editFormData.gradeLevel &&
    !!editFormData.section &&
    editFormData.schoolYearStart.length === 4 &&
    !!editFormData.schoolYearEnd &&
    !!editFormData.curriculumId;

  // Drop an adviser who is no longer assignable after another field changed.
  useEffect(() => {
    if (!addFormData.teacherId) return;
    const teacherId = Number(addFormData.teacherId);
    if (!addAdviserReady || getAssignedClassLabel(teacherId, addFormData.schoolYearStart)) {
      setAddFormData((current) => ({ ...current, teacherId: '' }));
      setAddTeacherSearchQuery('');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [addAdviserReady, addFormData.schoolYearStart, addFormData.teacherId, allClasses]);

  useEffect(() => {
    if (!editFormData.teacherId) return;
    const teacherId = Number(editFormData.teacherId);
    if (!editAdviserReady || getAssignedClassLabel(teacherId, editFormData.schoolYearStart, editingClass?.id)) {
      setEditFormData((current) => ({ ...current, teacherId: '' }));
      setEditTeacherSearchQuery('');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editAdviserReady, editFormData.schoolYearStart, editFormData.teacherId, allClasses, editingClass]);

  // Dynamically change color of dropdown fields in modals
  const getSelectColor = (value: string) => value ? "text-gray-900" : "border-gray-300 text-gray-500";

  // Return true on success so the assign modal closes only when the request worked.
  const handleAssignAdviser = async (teacherId: number): Promise<boolean> => {
    if (!selectedClass) return false;

    try {
      await assignClassAdviser(selectedClass.id, teacherId);
      await reloadClasses();
      return true;
    } catch (error) {
      console.error('Failed to assign class adviser:', error);
      return false;
    }
  };

  const handleAssignSubjectTeacher = async (
    subject: SubjectItem,
    teacherId: number
  ): Promise<boolean> => {
    try {
      await assignTeacherToSubject(subject.id, teacherId);
      await reloadSubjects();
      return true;
    } catch (error) {
      console.error('Failed to assign teacher:', error);
      return false;
    }
  };

  // Saves every changed subject and the breaks; throws so the schedule modal stays open and shows the message.
  // A save can clash with an item that is about to move (a subject or a break), so failed ones retry
  // while others make progress; only a full pass with no progress is reported as an error.
  const handleSaveSchedules = async (
    changes: { subject: SubjectItem; schedule: { time_start: string; time_end: string; days: DayCode[] } }[],
    breaks: ClassBreak[] | null,
  ) => {
    type Task = { label: string; run: () => Promise<void> };
    let pending: Task[] = changes.map((c) => ({
      label: c.subject.name,
      run: () => setSubjectSchedule(c.subject.id, c.schedule, true),
    }));
    if (breaks && selectedClass) {
      pending.push({ label: 'Recess/Lunch', run: () => setClassBreaks(selectedClass.id, breaks) });
    }
    try {
      while (pending.length > 0) {
        const failed: Task[] = [];
        let lastError: unknown;
        for (const task of pending) {
          try {
            await task.run();
          } catch (error) {
            lastError = error;
            failed.push(task);
          }
        }
        if (failed.length === pending.length) {
          const names = failed.map((t) => t.label).join(', ');
          const reason = lastError instanceof Error ? lastError.message : 'Request failed.';
          throw new Error(`Could not save: ${names}. ${reason}`);
        }
        pending = failed;
      }
      showSuccess('Schedules saved successfully.');
    } finally {
      await Promise.all([
        reloadSubjects(),
        queryClient.invalidateQueries({ queryKey: schoolKeys.principal.classBreaks(selectedClass?.id ?? 0) }),
      ]);
    }
  };

  const handleStudentsChanged = async () => {
    if (!selectedClass) return;

    await Promise.all([
      reloadClasses(),
      loadStudents(1, selectedClass.id),
    ]);
  };

  const handleDownloadStudentList = async (search: string) => {
    if (!selectedClass) return;
    setIsDownloadingStudentList(true);
    try {
      await downloadStudentList({ clist_id: selectedClass.id, name_contains: search });
    } catch (error) {
      // apiFetch already reports the failure to the user.
      console.error('Failed to download student list:', error);
    } finally {
      setIsDownloadingStudentList(false);
    }
  };

  const handleDownloadStudentTemplate = async () => {
    setIsDownloadingStudentTemplate(true);
    try {
      await downloadStudentListTemplate();
    } catch (error) {
      showError(
        error instanceof Error
          ? error.message
          : 'Failed to download student list template.'
      );
    } finally {
      setIsDownloadingStudentTemplate(false);
    }
  };

  return (
    <div className="h-screen w-screen flex flex-col overflow-hidden bg-gray-50">
      <NavbarPrincipal />

      {/* Main Container */}
      <div className="flex-1 flex overflow-hidden p-5 gap-5">
        
        {/* LEFT PANEL */}
        <div className={`
          bg-(--div-bg) flex flex-col
          w-full md:w-125 
          h-full rounded-xl border border-gray-200 shadow-sm
          ${isDetailView ? 'hidden md:flex' : 'flex'}
        `}>
          {/* Header with Add Class Button */}
          <div className="p-4 border-b border-gray-200 rounded-t-xl">
            <Button 
              className="w-full md:w-auto bg-(--button-green) hover:bg-green-700 text-white"
              onClick={handleOpenAddModal}
            >
              Add Class
            </Button>
          </div>

          {/* Filters */}
          <div className="p-4 space-y-4">
            <div className="flex flex-col md:flex-row gap-2">
              <div className="flex gap-2 flex-wrap">
                <Select value={gradeLevel} onValueChange={setGradeLevel}>
                  <SelectTrigger className="flex-1 min-w-0 bg-(--navbar-bg) border-none font-semibold">
                    <SelectValue placeholder="Grade Level" />
                  </SelectTrigger>
                  <SelectContent className="bg-(--navbar-bg) border-none font-semibold">
                    <SelectItem value="allgrades">All Grade Levels</SelectItem>
                    <SelectItem value="Kindergarten">Kindergarten</SelectItem>
                    <SelectItem value="Grade 1">Grade 1</SelectItem>
                    <SelectItem value="Grade 2">Grade 2</SelectItem>
                    <SelectItem value="Grade 3">Grade 3</SelectItem>
                    <SelectItem value="Grade 4">Grade 4</SelectItem>
                    <SelectItem value="Grade 5">Grade 5</SelectItem>
                    <SelectItem value="Grade 6">Grade 6</SelectItem>
                  </SelectContent>
                </Select>

                <Select value={section} onValueChange={setSection}>
                  <SelectTrigger className="flex-1 min-w-0 bg-(--navbar-bg) border-none font-semibold">
                    <SelectValue placeholder="Section" />
                  </SelectTrigger>
                  <SelectContent className="bg-(--navbar-bg) border-none font-semibold">
                    <SelectItem value="all">All Sections</SelectItem>
                    {uniqueSectionNames.map((name) => (
                      <SelectItem key={name} value={name}>
                        {name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>

                <Select value={year} onValueChange={setYear}>
                  <SelectTrigger className="flex-1 min-w-0 bg-(--navbar-bg) border-none font-semibold">
                    <SelectValue placeholder="Year" />
                  </SelectTrigger>
                  <SelectContent className="bg-(--navbar-bg) border-none font-semibold">
                    <SelectItem value="all">All Years</SelectItem>
                    {schoolYears.map((yr) => (
                      <SelectItem key={yr} value={yr}>
                        {yr}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>

                {hasActiveClassFilters ? (
                  <Button
                    className="flex-none bg-(--status-inactive) text-white transition-all duration-200 hover:brightness-110 hover:shadow-md active:scale-95"
                    onClick={handleClearClassFilters}
                    title="Clear Filters"
                  >
                    Clear Filters
                  </Button>
                ) : null}
              </div>
            </div>
          </div>

          {/* Class List */}
          <div className="flex-1 p-4 space-y-2 overflow-y-auto pb-4">
            {isLoadingClasses ? (
              <div className="text-center py-8 text-gray-500">Loading classes...</div>
            ) : filteredClasses.length > 0 ? (
              filteredClasses.map((classItem) => (
                <Card
                  key={classItem.id}
                  className={`group p-4 cursor-pointer transition-colors bg-white border-none hover:bg-(--status-active) hover:text-white ${
                    selectedClass?.id === classItem.id ? 'text-white bg-(--status-active)' : ''
                  }`}
                  onClick={() => {
                    setSelectedClass(classItem);
                    loadStudents(1, classItem.id);
                  }}
                >
                  <div className="flex justify-between items-start gap-3">
                    <div className="flex-1">
                      <h3 className="font-semibold text-base">
                        {classItem.grade} - {classItem.section}
                      </h3>
                      <p className={`text-sm transition-colors ${
                        selectedClass?.id === classItem.id 
                          ? 'text-(--tab-subtext)' 
                          : 'text-gray-500 group-hover:text-(--tab-subtext)'
                      }`}>
                        {classItem.start_year} - {classItem.end_year}
                      </p>
                    </div>
                    
                    <div className="flex items-center gap-3">
                      <span className="font-medium whitespace-nowrap">
                        {classItem.student_count || 0} Students
                      </span>
                      
                      <button
                        onClick={(e) => handleEditClass(classItem, e)}
                        className={`p-2 rounded-full transition-colors ${
                          selectedClass?.id === classItem.id
                            ? 'bg-white/20 hover:bg-white/30'
                            : 'bg-gray-100 hover:bg-gray-200 group-hover:bg-white/20 group-hover:hover:bg-white/30'
                        }`}
                        aria-label="Edit class"
                      >
                        <Edit 
                          className={`h-4 w-4 ${
                            selectedClass?.id === classItem.id
                              ? 'text-white'
                              : 'text-gray-600 group-hover:text-white'
                          }`}
                        />
                      </button>
                    </div>
                  </div>
                </Card>
              ))
            ) : (
              <div className="text-center py-8 text-gray-500">
                No classes found matching your criteria
              </div>
            )}
          </div>

          {/* Pagination Controls */}
          {classPagination.total > classPagination.limit && (
            <div className="p-4 border-t border-gray-200 flex items-center justify-between">
              <span className="text-sm text-gray-500">
                Page {classPagination.page} of {Math.ceil(classPagination.total / classPagination.limit)}
              </span>
              <div className="flex gap-2">
                <Button aria-label="Previous page"
                  variant="outline"
                  size="sm"
                  onClick={() => loadClasses(classPagination.page - 1)}
                  disabled={classPagination.page <= 1}
                >
                  <ChevronLeft className="h-4 w-4" />
                </Button>
                <Button aria-label="Next page"
                  variant="outline"
                  size="sm"
                  onClick={() => loadClasses(classPagination.page + 1)}
                  disabled={classPagination.page >= Math.ceil(classPagination.total / classPagination.limit)}
                >
                  <ChevronRight className="h-4 w-4" />
                </Button>
              </div>
            </div>
          )}
        </div>

        {/* RIGHT PANEL */}
        <div className={`
          bg-(--div-bg) h-full overflow-hidden flex flex-col
          w-full md:flex-1
          rounded-xl border border-gray-200 shadow-sm
          ${isDetailView ? 'flex' : 'hidden md:flex'}
        `}>
          {selectedClass ? (
            <div className="h-full flex flex-col w-full">
              <Tabs 
                defaultValue="subjects" 
                className="w-full h-full flex flex-col"
              >
                <TabsList className="w-full rounded-none rounded-t-xl bg-white p-0 border-b border-gray-200">
                  <TabsTrigger value="subjects" className="flex-1 rounded-none data-[state=active]:bg-(--div-bg)">
                    Subjects
                  </TabsTrigger>
                  <TabsTrigger value="students" className="flex-1 rounded-none data-[state=active]:bg-(--div-bg)">
                    Student List
                  </TabsTrigger>
                </TabsList>

                {/* SUBJECTS TAB */}
                <TabsContent value="subjects" className="flex-1 mt-0 overflow-hidden">
                  <Subjects
                    selectedClass={selectedClass}
                    subjects={classSubjects}
                    isLoadingSubjects={isLoadingSubjects}
                    teachers={teachers}
                    isLoadingTeachers={isLoadingTeachers}
                    onBack={() => setSelectedClass(null)}
                    onAssignTeacher={handleAssignTeacher}
                    onAssignAdviser={handleAssignAdviser}
                    onDeleteClass={() => setIsDeleteClassConfirmOpen(true)}
                    breaks={classBreaks}
                    onSaveSchedules={handleSaveSchedules}
                  />
                </TabsContent>

                {/* STUDENT LIST TAB */}
                <TabsContent value="students" className="flex-1 mt-0 overflow-hidden">
                  <StudentList
                    students={classStudents}
                    isLoadingStudents={isLoadingStudents}
                    onBack={() => setSelectedClass(null)}
                    onRemoveStudent={handleRemoveStudent}
                    onAddStudent={handleOpenAddStudentModal}
                    onDownloadList={handleDownloadStudentList}
                    isDownloadingList={isDownloadingStudentList}
                    onDownloadTemplate={handleDownloadStudentTemplate}
                    isDownloadingTemplate={isDownloadingStudentTemplate}
                  />
                </TabsContent>
              </Tabs>
            </div>
          ) : (
            <div className="flex items-center justify-center h-full">
              <p className="text-gray-500 text-lg text-center px-4">
                Please select a class from the left panel to view subjects and students
              </p>
            </div>
          )}
        </div>
      </div>

      {/* ADD CLASS MODAL */}
      <Dialog
        open={isAddModalOpen}
        onOpenChange={(open) => {
          if (isSubmitting) return;
          setIsAddModalOpen(open);
          if (!open) {
            setAddFormErrors({});
          }
        }}
      >
        <DialogContent className="bg-[#FFFACD] border-none max-w-md p-0 gap-0" showCloseButton={false}>
          <DialogHeader className="p-6 pb-4">
            <div className="flex items-center justify-between">
              <DialogTitle className="text-2xl font-bold text-gray-900">Add Class</DialogTitle>
              <button aria-label="Close"
                onClick={() => {
                  setIsAddModalOpen(false);
                  setAddFormErrors({});
                }}
                className="text-red-600 hover:text-red-700 transition-colors"
                disabled={isSubmitting}
              >
                <X className="h-8 w-8 font-bold" strokeWidth={3} />
              </button>
            </div>
            <DialogDescription className="sr-only">
              Create a class by selecting its grade level, section, school year, and class adviser.
            </DialogDescription>
          </DialogHeader>
          
          <div className="px-6 pb-6 space-y-4">
            {/* Grade Level */}
            <Select 
              value={addFormData.gradeLevel} 
              onValueChange={(value) => {
                const stillValid = !!findSectionForGrade(value, addFormData.section);
                setAddFormData({
                  ...addFormData,
                  gradeLevel: value,
                  section: stillValid ? addFormData.section : '',
                });
                setAddFormErrors((current) => ({ ...current, gradeLevel: '' }));
              }}
              disabled={isSubmitting || isLoadingGradeLevels}
            >
              <SelectTrigger className={`w-full h-12 bg-white ${addFormErrors.gradeLevel ? 'border-red-500 focus:ring-red-500/50' : getSelectColor(addFormData.gradeLevel)}`}>
                <SelectValue placeholder={isLoadingGradeLevels ? "Loading grade levels..." : "Grade Level"} />
              </SelectTrigger>
              <SelectContent className="bg-white font-semibold">
                {gradeLevels.map((grade) => (
                  <SelectItem key={grade.id} value={grade.name} className="hover:underline">
                    {grade.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <FormInputError message={addFormErrors.gradeLevel} />

            {/* DYNAMIC SECTIONS */}
            <Select 
              value={addFormData.section} 
              onValueChange={(value) => {
                setAddFormData({ ...addFormData, section: value });
                setAddFormErrors((current) => ({ ...current, section: '' }));
              }}
              disabled={isSubmitting || isLoadingSections || !addFormData.gradeLevel}
            >
              <SelectTrigger className={`w-full h-12 bg-white ${addFormErrors.section ? 'border-red-500 focus:ring-red-500/50' : getSelectColor(addFormData.section)}`}>
                <SelectValue placeholder={isLoadingSections ? "Loading sections..." : addFormData.gradeLevel ? "Section" : "Select a grade level first"} />
              </SelectTrigger>
              <SelectContent className="bg-white font-semibold">
                {getSectionsForGrade(addFormData.gradeLevel).map((sec) => (
                  <SelectItem key={sec.id} value={sec.name} className="hover:underline">
                    {sec.name}{sec.glId == null ? ' (no grade)' : ''}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {addFormData.gradeLevel && !isLoadingSections && !addSectionsForGrade.length ? (
              <p className="text-sm text-red-600">No sections available for this grade level</p>
            ) : null}
            <FormInputError message={addFormErrors.section} />
            <InlineAddSection
              gradeLevelId={gradeLevels.find((item) => item.name === addFormData.gradeLevel)?.id}
              disabled={isSubmitting}
              onCreated={async (name) => {
                await reloadSections();
                setAddFormData((current) => ({ ...current, section: name }));
                setAddFormErrors((current) => ({ ...current, section: '' }));
              }}
            />

            {/* School Year Start */}
            <StartYearCombobox
              value={addFormData.schoolYearStart}
              onChange={(value) => {
                const startYear = parseInt(value, 10);
                setAddFormData({
                  ...addFormData,
                  schoolYearStart: value,
                  schoolYearEnd: value.length === 4 && startYear <= MAX_SCHOOL_YEAR ? (startYear + 1).toString() : '',
                });
                setAddFormErrors((current) => ({
                  ...current,
                  schoolYearStart: value.length === 4 ? validateStartYear(value) : '',
                  schoolYearEnd: '',
                }));
              }}
              disabled={isSubmitting}
              invalid={!!addFormErrors.schoolYearStart}
              className={addFormErrors.schoolYearStart ? 'border-red-500 focus-visible:ring-red-500/50' : getSelectColor(addFormData.schoolYearStart)}
            />
            <FormInputError message={addFormErrors.schoolYearStart} />

            {/* School Year End (auto: start + 1) */}
            <Input aria-label="School Year End"
              readOnly
              disabled
              placeholder="School Year End"
              value={addFormData.schoolYearEnd}
              className={`h-12 bg-white ${addFormErrors.schoolYearEnd ? 'border-red-500' : getSelectColor(addFormData.schoolYearEnd)}`}
            />
            <FormInputError message={addFormErrors.schoolYearEnd} />

            {/* CURRICULUM */}
            <Select
              value={addFormData.curriculumId}
              onValueChange={(value) => {
                setAddFormData({ ...addFormData, curriculumId: value });
                setAddFormErrors((current) => ({ ...current, curriculumId: '' }));
              }}
              disabled={isSubmitting}
            >
              <SelectTrigger className={`w-full h-12 bg-white ${addFormErrors.curriculumId ? 'border-red-500 focus:ring-red-500/50' : getSelectColor(addFormData.curriculumId)}`}>
                <SelectValue placeholder="Curriculum" />
              </SelectTrigger>
              <SelectContent className="bg-white font-semibold">
                {renderCurriculumItems(activeCurriculums)}
              </SelectContent>
            </Select>
            <FormInputError message={addFormErrors.curriculumId} />
            {addCurriculumHasNoSubjects ? (
              <p role="alert" className="rounded-xl border border-red-300 bg-red-50 px-4 py-3 text-sm font-semibold text-red-700">
                Class creation is not possible: the {addCurriculum?.curr_name} curriculum has no subjects assigned to {addFormData.gradeLevel}. Assign subjects in Manage Curriculums or choose another curriculum.
              </p>
            ) : null}

            <div className="space-y-3">
              <div className="relative">
                <Search className="absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-gray-400" />
                <Input
                  type="text"
                  value={addTeacherSearchQuery}
                  placeholder={
                    isLoadingTeachers
                      ? 'Loading teachers...'
                      : addAdviserReady
                        ? 'Search class adviser by first or last name'
                        : 'Fill in the other fields first'
                  }
                  disabled={isSubmitting || isLoadingTeachers || !addAdviserReady}
                  onChange={(event) => {
                    const value = event.target.value;
                    setAddTeacherSearchQuery(value);
                    setAddFormData({ ...addFormData, teacherId: '' });
                    setAddFormErrors((current) => ({ ...current, teacherId: '' }));
                  }}
                  className={`h-12 bg-white pl-10 ${addFormErrors.teacherId ? 'border-red-500 focus-visible:ring-red-500/50' : ''}`}
                />
              </div>

              {selectedAddTeacher ? (
                <div className="rounded-lg border-2 border-green-500 bg-white p-4">
                  <p className="mb-2 text-sm font-semibold text-gray-700">Selected Teacher:</p>
                  <div className="flex items-center justify-between rounded-md bg-green-50 px-3 py-2">
                    <span className="font-medium text-gray-900">{selectedAddTeacher.name}</span>
                    <button aria-label="Clear selected adviser"
                      type="button"
                      onClick={() => {
                        setAddFormData({ ...addFormData, teacherId: '' });
                        setAddTeacherSearchQuery('');
                        setAddFormErrors((current) => ({ ...current, teacherId: '' }));
                      }}
                      className="text-red-600 transition-colors hover:text-red-700"
                      disabled={isSubmitting}
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              ) : addTeacherSearchQuery ? (
                <div className="max-h-62.5 overflow-y-auto rounded-lg border-2 border-gray-300 bg-white">
                  {rankedTeachersForAddModal.length > 0 ? (
                    <div className="divide-y divide-gray-200">
                      {rankedTeachersForAddModal.map((teacher, index) => {
                        const assignedTo = getAssignedClassLabel(teacher.id, addFormData.schoolYearStart);
                        return (
                        <button
                          key={buildTeacherListKey(teacher.id, index)}
                          type="button"
                          disabled={!!assignedTo}
                          onClick={() => {
                            setAddFormData({ ...addFormData, teacherId: teacher.id.toString() });
                            setAddTeacherSearchQuery(teacher.name);
                            setAddFormErrors((current) => ({ ...current, teacherId: '' }));
                          }}
                          className="w-full px-4 py-3 text-left transition-colors hover:bg-gray-50 disabled:cursor-not-allowed disabled:bg-gray-100 disabled:hover:bg-gray-100"
                        >
                          <span className={assignedTo ? 'text-gray-400' : 'text-gray-900'}>{teacher.name}</span>
                          {assignedTo ? (
                            <span className="block text-xs text-gray-500">Already assigned to {assignedTo}</span>
                          ) : null}
                        </button>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="p-4 text-center text-gray-500">No matching teachers found</div>
                  )}
                </div>
              ) : (
                <p className="text-sm text-gray-500">Search and choose the teacher who will be assigned as class adviser.</p>
              )}
              <FormInputError message={addFormErrors.teacherId} />
            </div>

            {/* Add Button */}
            <Button
              onClick={handleAddClass}
              disabled={isSubmitting || addCurriculumHasNoSubjects || (!!addFormData.gradeLevel && !isLoadingSections && !addSectionsForGrade.length)}
              className="w-full h-12 bg-(--button-green) hover:bg-green-700 text-white text-lg font-semibold mt-2 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {isSubmitting ? 'Adding...' : 'Add'}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* EDIT CLASS MODAL */}
      <Dialog open={isEditModalOpen} onOpenChange={(open) => { if (!isSubmitting) setIsEditModalOpen(open); }}>
        <DialogContent className="bg-[#FFFACD] border-none max-w-md p-0 gap-0" showCloseButton={false}>
          <DialogHeader className="p-6 pb-4">
            <div className="flex items-center justify-between">
              <DialogTitle className="text-2xl font-bold text-gray-900">Edit Class Information</DialogTitle>
              <button aria-label="Close"
                onClick={() => {
                  setIsEditModalOpen(false);
                  setEditTeacherSearchQuery('');
                }}
                className="text-red-600 hover:text-red-700 transition-colors"
                disabled={isSubmitting}
              >
                <X className="h-8 w-8 font-bold" strokeWidth={3} />
              </button>
            </div>
            <DialogDescription className="sr-only">
              Update the class details and assign a class adviser.
            </DialogDescription>
          </DialogHeader>

          {isEditLocked && editingClass ? (
            <div className="px-6 pb-6 space-y-4">
              <p role="alert" className="rounded-xl border border-red-300 bg-red-50 px-4 py-3 text-sm font-semibold text-red-700">
                This class cannot be edited because the curriculum it belongs to ({editingClass.curriculum_name}) is inactive.
              </p>
              <dl className="space-y-2 rounded-xl bg-white px-4 py-3 text-gray-900">
                {[
                  ['Grade Level', editingClass.grade],
                  ['Section', editingClass.section],
                  ['School Year', `${editingClass.start_year}-${editingClass.end_year}`],
                  ['Class Adviser', editingClass.teacher_name || 'Not Assigned'],
                  ['Curriculum', editingClass.curriculum_name || 'Not Assigned'],
                ].map(([label, value]) => (
                  <div key={label} className="flex justify-between gap-4">
                    <dt className="font-semibold">{label}</dt>
                    <dd>{value}</dd>
                  </div>
                ))}
              </dl>
            </div>
          ) : (
          <div className="px-6 pb-6 space-y-4">
            {/* Grade Level */}
            <Select 
              value={editFormData.gradeLevel} 
              onValueChange={(value) =>
                setEditFormData({
                  ...editFormData,
                  gradeLevel: value,
                  section: findSectionForGrade(value, editFormData.section) ? editFormData.section : '',
                })
              }
              disabled={isSubmitting || isLoadingGradeLevels}
            >
              <SelectTrigger className="w-full h-12 bg-white border-gray-300">
                <SelectValue />
              </SelectTrigger>
              <SelectContent className="bg-white font-semibold">
                {gradeLevels.map((grade) => (
                  <SelectItem key={grade.id} value={grade.name} className="hover:underline">
                    {grade.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            {/* DYNAMIC SECTIONS */}
            <Select 
              value={editFormData.section} 
              onValueChange={(value) => setEditFormData({...editFormData, section: value})}
              disabled={isSubmitting || isLoadingSections}
            >
              <SelectTrigger className="w-full h-12 bg-white border-gray-300">
                <SelectValue />
              </SelectTrigger>
              <SelectContent className="bg-white font-semibold">
                {getSectionsForGrade(editFormData.gradeLevel).map((sec) => (
                  <SelectItem key={sec.id} value={sec.name} className="hover:underline">
                    {sec.name}{sec.glId == null ? ' (no grade)' : ''}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <InlineAddSection
              gradeLevelId={gradeLevels.find((item) => item.name === editFormData.gradeLevel)?.id}
              disabled={isSubmitting}
              onCreated={async (name) => {
                await reloadSections();
                setEditFormData((current) => ({ ...current, section: name }));
              }}
            />

            {/* School Year Start */}
            <StartYearCombobox
              value={editFormData.schoolYearStart}
              onChange={(value) => {
                const startYear = parseInt(value, 10);
                setEditFormData({
                  ...editFormData,
                  schoolYearStart: value,
                  schoolYearEnd: value.length === 4 && startYear <= MAX_SCHOOL_YEAR ? (startYear + 1).toString() : '',
                });
                setEditStartYearError(
                  value.length === 4 ? validateStartYear(value, editingClass?.start_year) : '',
                );
              }}
              disabled={isSubmitting}
              invalid={!!editStartYearError}
              className={editStartYearError ? 'border-red-500 focus-visible:ring-red-500/50' : 'border-gray-300'}
            />
            <FormInputError message={editStartYearError} />

            {/* School Year End (auto: start + 1) */}
            <Input aria-label="School Year End"
              readOnly
              disabled
              placeholder="School Year End"
              value={editFormData.schoolYearEnd}
              className="h-12 bg-white border-gray-300"
            />

            {/* CURRICULUM */}
            <Select
              value={editFormData.curriculumId}
              onValueChange={(value) => setEditFormData({ ...editFormData, curriculumId: value })}
              disabled={isSubmitting}
            >
              <SelectTrigger className="w-full h-12 bg-white border-gray-300">
                <SelectValue placeholder="Curriculum" />
              </SelectTrigger>
              <SelectContent className="bg-white font-semibold">
                {renderCurriculumItems(editCurriculumOptions)}
              </SelectContent>
            </Select>

            {/* DYNAMIC TEACHERS */}
            <div className="space-y-3">
              <div className="relative">
                <Search className="absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-gray-400" />
                <Input
                  type="text"
                  value={editTeacherSearchQuery}
                  placeholder={
                    isLoadingTeachers
                      ? 'Loading teachers...'
                      : editAdviserReady
                        ? 'Search class adviser by first or last name'
                        : 'Fill in the other fields first'
                  }
                  disabled={isSubmitting || isLoadingTeachers || !editAdviserReady}
                  onChange={(event) => {
                    const value = event.target.value;
                    setEditTeacherSearchQuery(value);
                    setEditFormData({ ...editFormData, teacherId: '' });
                  }}
                  className="h-12 bg-white pl-10"
                />
              </div>

              {selectedEditTeacher ? (
                <div className="rounded-lg border-2 border-green-500 bg-white p-4">
                  <p className="mb-2 text-sm font-semibold text-gray-700">Selected Teacher:</p>
                  <div className="flex items-center justify-between rounded-md bg-green-50 px-3 py-2">
                    <span className="font-medium text-gray-900">{selectedEditTeacher.name}</span>
                    <button aria-label="Clear selected adviser"
                      type="button"
                      onClick={() => {
                        setEditFormData({ ...editFormData, teacherId: '' });
                        setEditTeacherSearchQuery('');
                      }}
                      className="text-red-600 transition-colors hover:text-red-700"
                      disabled={isSubmitting}
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              ) : editTeacherSearchQuery ? (
                <div className="max-h-62.5 overflow-y-auto rounded-lg border-2 border-gray-300 bg-white">
                  {rankedTeachersForEditModal.length > 0 ? (
                    <div className="divide-y divide-gray-200">
                      {rankedTeachersForEditModal.map((teacher, index) => {
                        const assignedTo = getAssignedClassLabel(teacher.id, editFormData.schoolYearStart, editingClass?.id);
                        return (
                        <button
                          key={buildTeacherListKey(teacher.id, index)}
                          type="button"
                          disabled={!!assignedTo}
                          onClick={() => {
                            setEditFormData({ ...editFormData, teacherId: teacher.id.toString() });
                            setEditTeacherSearchQuery(teacher.name);
                          }}
                          className="w-full px-4 py-3 text-left transition-colors hover:bg-gray-50 disabled:cursor-not-allowed disabled:bg-gray-100 disabled:hover:bg-gray-100"
                        >
                          <span className={assignedTo ? 'text-gray-400' : 'text-gray-900'}>{teacher.name}</span>
                          {assignedTo ? (
                            <span className="block text-xs text-gray-500">Already assigned to {assignedTo}</span>
                          ) : null}
                        </button>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="p-4 text-center text-gray-500">No matching teachers found</div>
                  )}
                </div>
              ) : (
                <p className="text-sm text-gray-500">Search and choose the teacher who will be assigned as class adviser.</p>
              )}
            </div>

            {/* Save Changes Button */}
            <Button
              onClick={handleSaveChanges}
              disabled={isSubmitting}
              className="w-full h-12 bg-(--button-green) hover:bg-green-700 text-white text-lg font-semibold mt-2 disabled:cursor-not-allowed disabled:bg-gray-400 disabled:text-white disabled:hover:bg-gray-400"
            >
              {isSubmitting ? 'Saving...' : 'Save Changes'}
            </Button>
          </div>
          )}
        </DialogContent>
      </Dialog>

      <StudentAddModal
        isOpen={isAddStudentModalOpen}
        onClose={() => setIsAddStudentModalOpen(false)}
        selectedClass={selectedClass}
        existingStudents={classStudents}
        onStudentsChanged={handleStudentsChanged}
        onBatchUpload={uploadStudentList}
      />

      <ActionConfirmationModal
        isOpen={isAddConfirmOpen}
        onClose={() => setIsAddConfirmOpen(false)}
        onConfirm={handleAddClassConfirm}
        title="Confirm Add Class"
        message={`Are you sure you want to add the class ${addFormData.gradeLevel} - ${addFormData.section}?`}
        confirmLabel="Add Class"
        isLoading={isSubmitting}
      />

      <ActionConfirmationModal
        isOpen={isEditConfirmOpen}
        onClose={() => setIsEditConfirmOpen(false)}
        onConfirm={handleEditClassConfirm}
        title="Confirm Save Changes"
        message="Are you sure you want to save the changes to this class?"
        confirmLabel="Save Changes"
        isLoading={isSubmitting}
      />

      <ActionConfirmationModal
        isOpen={isDeleteClassConfirmOpen}
        onClose={() => setIsDeleteClassConfirmOpen(false)}
        onConfirm={handleDeleteClassConfirm}
        title="Delete Class"
        message={`Delete ${selectedClass?.grade} - ${selectedClass?.section} (${selectedClass?.start_year}-${selectedClass?.end_year})? Its subjects and student enrollments in this class will be removed. This cannot be undone.`}
        confirmLabel="Delete Class (Irreversible)"
        confirmVariant="destructive"
        isLoading={isSubmitting}
      />

      <ActionConfirmationModal
        isOpen={isRemoveStudentConfirmOpen}
        onClose={() => setIsRemoveStudentConfirmOpen(false)}
        onConfirm={handleRemoveStudentConfirm}
        title="Confirm Remove Student"
        message={`Are you sure you want to remove ${studentToRemove?.name} from this class?`}
        confirmLabel="Remove Student"
        isLoading={isSubmitting}
      />
    </div>
  );
};
