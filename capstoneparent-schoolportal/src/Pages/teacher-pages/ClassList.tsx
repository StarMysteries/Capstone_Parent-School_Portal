import { NavbarTeacher } from "@/components/teacher/NavbarTeacher";
import { useState, useMemo, useEffect, useRef } from 'react';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { ArrowLeft, CalendarDays, Search, Download, Upload, Loader2, Info } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ImportResultModal } from '@/components/general/ImportResultModal';
import { useClassData } from '@/Pages/teacher-pages/hooks/useClassData';
import type { ClassItem, SubjectItem, Student } from '@/Pages/teacher-pages/types';
import { ClassSummary } from "./ClassSummary";
import { StudentGrades } from "./StudentGrades";
import { SubjectSummary } from "./SubjectSummary";
import { FileUploadModal } from './FileUploadModal';
import { QuarterlyAverages } from './QuarterlyAverages';
import { TablePager } from './TablePager';
import { usePagination } from './hooks/usePagination';
import { ViewScheduleModal } from '@/components/general/ViewScheduleModal';
import {
  downloadAttendanceTemplate,
  downloadGradeSheetTemplate,
  downloadSubjectGradeSheetTemplate,
  exportAllQuartersGradeSheet,
  uploadAttendanceSheet,
  uploadGradeAttendanceWorkbook,
  uploadSubjectGradeSheet,
} from './services/fileService';
import { fetchStudentById } from './services/api';
import { useQueryClient } from '@tanstack/react-query';
import { invalidateSchoolData } from '@/lib/queryKeys.school';
import { useApiFeedbackStore } from '@/lib/store/apiFeedbackStore';
import type { ImportSummaryData } from '@/lib/importSummary';
import { resolveImportSummary } from '@/lib/importSummary';

const GradeUploadNotice = () => (
  <div className="mb-4 rounded-lg border border-amber-200 border-l-4 border-l-amber-500 bg-amber-50 p-4 sm:p-5 text-gray-800">
    <div className="mb-3 flex items-center gap-2">
      <Info className="h-5 w-5 shrink-0 text-amber-600" aria-hidden="true" />
      <h2 className="text-base sm:text-lg font-bold text-amber-950">Important Notes</h2>
    </div>
    <ul className="space-y-2 text-sm sm:text-base list-disc pl-5 sm:pl-6 leading-relaxed text-amber-950">
      <li><strong>Enter a grade to update:</strong> To update a student&apos;s grade, you must enter a grade from <strong>0 to 100</strong> in the uploaded file. Blank cells are not updated.</li>
      <li><strong>Replaces old grades:</strong> Uploading new grades <strong>replaces</strong> the existing grades for the students and quarters in the file.</li>
    </ul>
  </div>
);

export const ClassList = () => {
  const showError = useApiFeedbackStore((state) => state.showError);
  const [selectedClass, setSelectedClass] = useState<ClassItem | null>(null);
  const [selectedSubject, setSelectedSubject] = useState<SubjectItem | null>(null);
  const [activeTab, setActiveTab] = useState('class');
  
  // Class filters
  const [classGradeLevel, setClassGradeLevel] = useState('allgrades');
  const [classSection, setClassSection] = useState('all');
  const [classYear, setClassYear] = useState('all');
  
  // Subject filters
  const [subjectGradeLevel, setSubjectGradeLevel] = useState('allgrades');
  const [subjectSection, setSubjectSection] = useState('all');
  const [subjectYear, setSubjectYear] = useState('all');
  const [subjectSearchQuery, setSubjectSearchQuery] = useState('');

  // Student filters (reused for both class and subject views)
  const [studentSearchQuery, setStudentSearchQuery] = useState('');
  const [remarksFilter, setRemarksFilter] = useState('all');

  // Student selection
  const [selectedStudent, setSelectedStudent] = useState<Student | null>(null);
  const [isLoadingStudentDetail, setIsLoadingStudentDetail] = useState(false);

  // Grade 3-6 advisers view grades only (enforced on the backend too).
  const isViewOnlyAdviserClass = /^Grade [3-6]$/.test(selectedClass?.grade ?? '');

  // Modal states for file uploads
  const [isImportWorkbookModalOpen, setIsImportWorkbookModalOpen] = useState(false);
  const [isImportAttendanceModalOpen, setIsImportAttendanceModalOpen] = useState(false);
  const [isViewScheduleModalOpen, setIsViewScheduleModalOpen] = useState(false);
  const [importSummary, setImportSummary] = useState<ImportSummaryData | null>(null);
  const [isDownloadingClassTemplate, setIsDownloadingClassTemplate] = useState(false);
  const [isExportingClassGrades, setIsExportingClassGrades] = useState(false);

  // Use custom hook for data management
  const {
    classes,
    sections,
    gradeLevels,
    subjects,
    allStudents,
    isLoadingClasses,
    isLoadingSubjects,
    isLoadingStudents,
    filterClasses,
    filterSubjects,
    filterStudents,
    getStudentsForClass,
    loadStudents,
  } = useClassData();
  const queryClient = useQueryClient();

  // Section names offered for a grade filter: that grade's sections plus legacy
  // sections without a grade. All unique names when no grade is selected.
  const getSectionNamesForGrade = (gradeName: string) => {
    const grade = gradeName === 'allgrades'
      ? undefined
      : gradeLevels.find((item) => item.name === gradeName);
    const scoped = grade
      ? sections.filter((sec) => sec.glId === grade.id || sec.glId == null)
      : sections;
    return Array.from(new Set(scoped.map((sec) => sec.name)));
  };

  const classSectionNames = getSectionNamesForGrade(classGradeLevel);
  const subjectSectionNames = getSectionNamesForGrade(subjectGradeLevel);

  const handleClassGradeChange = (value: string) => {
    setClassGradeLevel(value);
    if (classSection !== 'all' && !getSectionNamesForGrade(value).includes(classSection)) {
      setClassSection('all');
    }
  };

  const handleSubjectGradeChange = (value: string) => {
    setSubjectGradeLevel(value);
    if (subjectSection !== 'all' && !getSectionNamesForGrade(value).includes(subjectSection)) {
      setSubjectSection('all');
    }
  };

  // Apply filters
  const filteredClasses = useMemo(
    () => filterClasses(classes, classGradeLevel, classSection, classYear),
    [filterClasses, classes, classGradeLevel, classSection, classYear]
  );

  const filteredSubjects = useMemo(
    () => filterSubjects(subjects, subjectSearchQuery, subjectGradeLevel, subjectSection, subjectYear),
    [filterSubjects, subjects, subjectSearchQuery, subjectGradeLevel, subjectSection, subjectYear]
  );

  const studentsForSelectedClass = useMemo(
    () => selectedClass ? getStudentsForClass(allStudents, selectedClass.clist_id) : [],
    [getStudentsForClass, selectedClass, allStudents]
  );

  // Generate unique school years from existing classes
  const schoolYears = useMemo(() => {
    const yearsSet = new Set<string>();
    classes.forEach(c => {
      yearsSet.add(`${c.syear_start}-${c.syear_end}`);
    });
    return Array.from(yearsSet).sort().reverse();
  }, [classes]);

  // Default both year filters to the current school year once, when it exists in the data.
  const defaultedYear = useRef(false);
  useEffect(() => {
    if (defaultedYear.current || schoolYears.length === 0) return;
    defaultedYear.current = true;
    const y = new Date().getFullYear();
    const current = `${y}-${y + 1}`;
    if (schoolYears.includes(current)) {
      setClassYear(current);
      setSubjectYear(current);
    }
  }, [schoolYears]);

  // Students for selected subject (filtered by subject record enrollment)
  const studentsForSelectedSubject = useMemo(() => {
    if (!selectedSubject) return [];

    const subjectClassIds = selectedSubject.classListIds ?? [];

    return allStudents.filter(
      (student) =>
        student.subject_records?.some((sr) => {
          if (sr.srecord_id === selectedSubject.srecord_id) {
            return true;
          }

          const belongsToSelectedClass = sr.subject_record?.class_lists?.some((classList) =>
            subjectClassIds.includes(classList.clist_id)
          );

          return Boolean(
            belongsToSelectedClass &&
            sr.subject_name === selectedSubject.subject_name
          );
        }) ?? false
    );
  }, [selectedSubject, allStudents]);

  // Extract subject-specific grades for display
  const subjectStudentGrades = useMemo(() => {
    if (!selectedSubject) return [];

    return studentsForSelectedSubject
      .map((student) => {
        const subjectGrade = student.subject_records?.find(
          (sg) => sg.srecord_id === selectedSubject.srecord_id
        );

        return {
          id: student.student_id,
          name: student.name,
          lrn: student.lrn_number,
          finalAvgGrade: subjectGrade?.avg_grade ?? 'N/A',
          remarks: subjectGrade?.remarks ?? 'N/A',
        };
      })
      .sort((a, b) => (a.name || '').localeCompare(b.name || ''));
  }, [studentsForSelectedSubject, selectedSubject]);

  // Filter subject students (reuse same filters)
  const filteredSubjectStudents = useMemo(() => {
    return subjectStudentGrades.filter((student) => {
      const matchesSearch =
        (student.name || '').toLowerCase().includes(studentSearchQuery.toLowerCase()) ||
        (student.lrn || '').includes(studentSearchQuery);
      const matchesRemarks = remarksFilter === 'all' || student.remarks === remarksFilter;

      return matchesSearch && matchesRemarks;
    });
  }, [subjectStudentGrades, studentSearchQuery, remarksFilter]);

  const filteredStudents = useMemo(
    () => filterStudents(studentsForSelectedClass, studentSearchQuery, remarksFilter),
    [filterStudents, studentsForSelectedClass, studentSearchQuery, remarksFilter]
  );
  const classPager = usePagination(
    filteredStudents,
    `${selectedClass?.clist_id}|${studentSearchQuery}|${remarksFilter}`,
  );
  const subjectPager = usePagination(
    filteredSubjectStudents,
    `${selectedSubject?.srecord_id}|${studentSearchQuery}|${remarksFilter}`,
  );
  const hasActiveClassFilters =
    classGradeLevel !== 'allgrades' || classSection !== 'all' || classYear !== 'all';
  const hasActiveSubjectFilters =
    subjectSearchQuery.trim() !== '' ||
    subjectGradeLevel !== 'allgrades' ||
    subjectSection !== 'all' ||
    subjectYear !== 'all';
  const hasActiveStudentFilters =
    studentSearchQuery.trim() !== '' || remarksFilter !== 'all';

  const isDetailView = selectedClass !== null || selectedSubject !== null;

  // Download handlers
  const handleDownloadTemplate = async () => {
    setIsDownloadingClassTemplate(true);
    try {
      if (activeTab === 'subject' && selectedSubject) {
        await downloadSubjectGradeSheetTemplate(selectedSubject.srecord_id);
      } else {
        await downloadGradeSheetTemplate(selectedClass?.clist_id);
      }
    } catch {
      showError('Failed to download template. Please try again.');
    } finally {
      setIsDownloadingClassTemplate(false);
    }
  };

  const handleDownloadAttendanceTemplate = async () => {
    setIsDownloadingClassTemplate(true);
    try {
      await downloadAttendanceTemplate(selectedClass?.clist_id);
    } catch {
      showError('Failed to download template. Please try again.');
    } finally {
      setIsDownloadingClassTemplate(false);
    }
  };

  const handleImportAttendance = async (file: File) => {
    if (!selectedClass) return;
    const response = await uploadAttendanceSheet(selectedClass.clist_id, file);
    await invalidateSchoolData(queryClient);
    setImportSummary(resolveImportSummary(response));
  };

  const handleExportAllQuartersGrades = async () => {
    if (!selectedClass) return;

    setIsExportingClassGrades(true);
    try {
      await exportAllQuartersGradeSheet(selectedClass.clist_id);
    } catch {
      showError('Failed to export grades. Please try again.');
    } finally {
      setIsExportingClassGrades(false);
    }
  };

  const handleImportWorkbook = async (file: File) => {
    try {
      let response;
      
      if (activeTab === 'subject' && selectedSubject) {
        response = await uploadSubjectGradeSheet(selectedSubject.srecord_id, file);
        await invalidateSchoolData(queryClient);
      } else if (selectedClass) {
        response = await uploadGradeAttendanceWorkbook(selectedClass.clist_id, file);
        await invalidateSchoolData(queryClient);
      } else {
        return;
      }

      setImportSummary(resolveImportSummary(response));
    } catch (error) {
      throw error instanceof Error ? error : new Error('Failed to upload grade and attendance data');
    }
  };

  const handleSelectStudent = async (student: Student) => {
    setSelectedStudent(student);
    setIsLoadingStudentDetail(true);

    try {
      const detailedStudent = await fetchStudentById(student.student_id);
      setSelectedStudent({
        ...student,
        ...detailedStudent,
        gradeSection: detailedStudent.gradeSection || student.gradeSection,
        schoolYear: detailedStudent.schoolYear || student.schoolYear,
        finalAvgGrade:
          detailedStudent.finalAvgGrade === 'N/A'
            ? student.finalAvgGrade
            : detailedStudent.finalAvgGrade,
        remarks:
          detailedStudent.remarks === 'N/A'
            ? student.remarks
            : detailedStudent.remarks,
      });
    } catch (error) {
      console.error('Error fetching student details:', error);
      showError('Failed to load student details. Please try again.');
    } finally {
      setIsLoadingStudentDetail(false);
    }
  };

  return (
    // ROOT CONTAINER
    <div className="h-screen w-screen flex flex-col overflow-hidden bg-gray-50"> 
      <NavbarTeacher/>

      {/* CONTAINER: */}
      <div className="flex-1 flex flex-col md:flex-row overflow-hidden p-5 gap-5">
        
        {/* LEFT PANEL */}
        <div className={`
            bg-(--div-bg) flex flex-col
            w-full md:w-125 
            h-full rounded-xl border border-gray-200 shadow-sm
            ${isDetailView ? 'hidden md:flex' : 'flex'}
        `}>
          <Tabs 
            defaultValue="class" 
            className="w-full h-full flex flex-col"
            onValueChange={(value) => setActiveTab(value)}
          >
             <TabsList className="w-full rounded-none rounded-t-xl bg-white p-0 border-b border-gray-200">
               <TabsTrigger value="class" className="flex-1 rounded-none data-[state=active]:bg-(--div-bg)">
                 Class List
               </TabsTrigger>
               <TabsTrigger value="subject" className="flex-1 rounded-none data-[state=active]:bg-(--div-bg)">
                 Subject List
               </TabsTrigger>
             </TabsList>

             {/* CLASS TAB CONTENT */}
             <TabsContent value="class" className="flex-1 p-4 space-y-4 mt-0 overflow-y-auto">
                <div className="flex flex-col md:flex-row gap-2">
                  <div className="flex gap-2 w-full min-w-0">
                      <Select value={classGradeLevel} onValueChange={handleClassGradeChange}>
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

                     <Select value={classSection} onValueChange={setClassSection}>
                       <SelectTrigger className="flex-1 min-w-0 bg-(--navbar-bg) border-none font-semibold">
                         <SelectValue placeholder="Section" />
                       </SelectTrigger>
                       <SelectContent className="bg-(--navbar-bg) border-none font-semibold">
                          <SelectItem value="all">All Sections</SelectItem>
                         {classSectionNames.map((name) => (
                            <SelectItem key={name} value={name}>
                              {name}
                            </SelectItem>
                         ))}
                       </SelectContent>
                     </Select>

                     <Select value={classYear} onValueChange={setClassYear}>
                       <SelectTrigger className="min-w-0 bg-(--navbar-bg) border-none font-semibold">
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
                        onClick={() => {
                            setClassGradeLevel('allgrades');
                            setClassSection('all');
                            setClassYear('all');
                        }}
                        title="Clear Filters"
                      >
                        Clear Filters
                      </Button>
                    ) : null}
                  </div>
                </div>

                {/* Class List */}
                <div className="space-y-2 pb-4">
                  {isLoadingClasses ? (
                    <div className="text-center py-8 text-gray-500">Loading classes...</div>
                  ) : filteredClasses.length > 0 ? (
                    filteredClasses.map((classItem, index) => (
                      <Card
                        key={classItem.clist_id ?? `${classItem.gl_id}-${classItem.section_id}-${classItem.syear_start}-${index}`}
                        className={`group p-4 cursor-pointer transition-colors bg-white border-none hover:bg-(--status-active) hover:text-white ${
                          selectedClass?.clist_id === classItem.clist_id ? 'text-white bg-(--status-active)' : ''
                        }`}
                        onClick={() => {
                          setSelectedClass(classItem);
                          setRemarksFilter('all');
                          setStudentSearchQuery('');
                          setSelectedStudent(null);
                          loadStudents(classItem.clist_id);
                        }}
                      >
                          <div className="flex justify-between items-start">
                            <div>
                              <h3 className="font-semibold text-base">{classItem.grade} - {classItem.section_name}</h3>
                              <p className={`text-sm transition-colors ${selectedClass?.clist_id === classItem.clist_id ? 'text-(--tab-subtext)' : 'text-gray-500 group-hover:text-(--tab-subtext)'}`}>
                                {classItem.syear_start} - {classItem.syear_end}
                              </p>
                            </div>
                            {/* DYNAMIC STUDENT COUNT */}
                              <span className="font-medium whitespace-nowrap">
                                {classItem.student_count || 0} Students
                              </span>
                         </div>
                      </Card>
                    ))
                  ) : (
                    <div className="text-center py-8 text-gray-500">No classes found matching your criteria</div>
                  )}
                </div>
             </TabsContent>

             {/* SUBJECT TAB CONTENT */}
             <TabsContent value="subject" className="flex-1 p-4 space-y-4 mt-0 overflow-y-auto">
                <div className="space-y-2">
                  <div className="relative">
                    <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 text-gray-400 h-4 w-4" />
                    <Input aria-label="Search subjects"
                      type="text"
                      placeholder="Search subjects..."
                      value={subjectSearchQuery}
                      onChange={(e) => setSubjectSearchQuery(e.target.value)}
                      className="pl-10 bg-white border-gray-300"
                    />
                  </div>
                  
                  <div className="flex gap-2">
                    <Select value={subjectGradeLevel} onValueChange={handleSubjectGradeChange}>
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

                    <Select value={subjectSection} onValueChange={setSubjectSection}>
                      <SelectTrigger className=" flex-1 min-w-0 bg-(--navbar-bg) border-none font-semibold">
                        <SelectValue placeholder="Section" />
                      </SelectTrigger>
                      <SelectContent className="bg-(--navbar-bg) border-none font-semibold">
                        <SelectItem value="all">All Sections</SelectItem>
                        {subjectSectionNames.map((name) => (
                            <SelectItem key={name} value={name}>
                              {name}
                            </SelectItem>
                         ))}
                      </SelectContent>
                    </Select>

                    <Select value={subjectYear} onValueChange={setSubjectYear}>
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

                    {hasActiveSubjectFilters ? (
                      <Button
                        className="flex-none bg-(--status-inactive) text-white transition-all duration-200 hover:brightness-110 hover:shadow-md active:scale-95"
                        onClick={() => {
                            setSubjectSearchQuery('');
                            setSubjectGradeLevel('allgrades');
                            setSubjectSection('all');
                            setSubjectYear('all');
                        }}
                        title="Clear Filters"
                      >
                        Clear Filters
                      </Button>
                    ) : null}
                  </div>
                </div>

                <div className="space-y-2 pb-4">
                  {isLoadingSubjects ? (
                    <div className="text-center py-8 text-gray-500">Loading subjects...</div>
                  ) : filteredSubjects.length > 0 ? (
                    filteredSubjects.map((subjectItem, index) => (
                      <Card
                        key={subjectItem.srecord_id ?? `${subjectItem.subject_name}-${subjectItem.syear_start}-${subjectItem.syear_end}-${index}`}
                        className={`group p-4 cursor-pointer transition-colors bg-white border-none hover:bg-(--status-active) hover:text-white ${
                          selectedSubject?.srecord_id === subjectItem.srecord_id ? 'text-white bg-(--status-active)' : ''
                        }`}
                        onClick={() => {
                          setSelectedSubject(subjectItem);
                          setRemarksFilter('all');
                          setStudentSearchQuery('');
                          setSelectedStudent(null);

                          const subjectClassId = subjectItem.classListIds?.[0];
                          loadStudents(subjectClassId);
                        }}
                      >
                        <div className="flex justify-between items-start gap-4">
                          <div className="flex-1 min-w-0">
                            <h3 className="font-semibold text-base" title={subjectItem.subject_name}>
                              {subjectItem.subject_name}
                            </h3>
                            <p className={`text-sm transition-colors ${
                              selectedSubject?.srecord_id === subjectItem.srecord_id 
                                ? 'text-(--tab-subtext)' 
                                : 'text-gray-500 group-hover:text-(--tab-subtext)'
                            }`}>
                              {subjectItem.grade} - {subjectItem.section}
                            </p>
                          </div>
                          <div className="text-right flex-shrink-0 whitespace-nowrap">
                            <p className={`text-sm font-medium transition-colors ${
                              selectedSubject?.srecord_id === subjectItem.srecord_id
                                ? 'text-white'
                                : 'text-gray-700 group-hover:text-white'
                            }`}>
                              {subjectItem.studentCount ?? 0} Students
                            </p>
                            <p className={`text-sm transition-colors ${
                              selectedSubject?.srecord_id === subjectItem.srecord_id 
                                ? 'text-(--tab-subtext)' 
                                : 'text-gray-500 group-hover:text-(--tab-subtext)'
                            }`}>
                              {subjectItem.syear_start} - {subjectItem.syear_end}
                            </p>
                          </div>
                        </div>
                      </Card>
                    ))
                  ) : (
                    <div className="text-center py-8 text-gray-500">
                      No subjects found matching your criteria
                    </div>
                  )}
                </div>
             </TabsContent>
          </Tabs>
        </div>

        {/* RIGHT PANEL */}
        <div className={`
            bg-(--div-bg) h-full overflow-y-auto flex flex-col
            w-full md:flex-1
            rounded-xl border border-gray-200 shadow-sm
            ${isDetailView ? 'flex' : 'hidden md:flex'}
        `}>
          {activeTab === 'class' && (
            selectedClass ? (
              <div className="h-full flex flex-col w-full">
                <Tabs 
                  defaultValue="students" 
                  className="w-full h-full flex flex-col"
                >
                  <TabsList className="w-full rounded-none rounded-t-xl bg-white p-0 border-b border-gray-200">
                    <TabsTrigger value="students" className="flex-1 rounded-none data-[state=active]:bg-(--div-bg)">
                      Student List
                    </TabsTrigger>
                    <TabsTrigger value="quarterly" className="flex-1 rounded-none data-[state=active]:bg-(--div-bg)">
                      Quarterly Averages
                    </TabsTrigger>
                    <TabsTrigger value="summary" className="flex-1 rounded-none data-[state=active]:bg-(--div-bg)">
                      Class Summary
                    </TabsTrigger>
                  </TabsList>

                  <TabsContent value="students" className="flex-1 p-4 md:p-6 space-y-4 mt-0 overflow-y-auto">
                    {selectedStudent ? (
                      // Show Student Grades when a student is selected
                      <StudentGrades 
                        student={selectedStudent} 
                        onBack={() => setSelectedStudent(null)} 
                        isLoading={isLoadingStudentDetail}
                      />
                    ) : (
                    <>
                      <div className="flex gap-3 flex-wrap items-center justify-center md:justify-start">
                        <Button 
                          className="bg-(--button-green) hover:bg-green-700 text-white"
                          onClick={() => {
                            setSelectedClass(null);
                            setRemarksFilter('all');
                            setStudentSearchQuery('');
                            setSelectedStudent(null);
                          }}
                        >
                          <ArrowLeft className="mr-2 h-4 w-4" />
                          Back
                        </Button>
                        
                        <div className="relative flex-1 md:flex-none w-full md:max-w-md min-w-50">
                          <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 text-gray-400 h-4 w-4" />
                          <Input aria-label="Search LRN or student name"
                            type="text"
                            placeholder="Search LRN or student name..."
                            value={studentSearchQuery}
                            onChange={(e) => setStudentSearchQuery(e.target.value)}
                            className="pl-10 bg-white border-none"
                          />
                        </div>

                        <Select value={remarksFilter} onValueChange={setRemarksFilter}>
                          <SelectTrigger className="bg-(--navbar-bg) border-none font-semibold w-37.5">
                            <SelectValue placeholder="Remarks" />
                          </SelectTrigger>
                          <SelectContent className="bg-(--navbar-bg) border-none font-semibold w-37.5">
                            <SelectItem value="all">All Remarks</SelectItem>
                            <SelectItem value="PASSED">Passed</SelectItem>
                            <SelectItem value="FAILED">Failed</SelectItem>
                            <SelectItem value="N/A">N/A</SelectItem>
                          </SelectContent>
                        </Select>

                        {hasActiveStudentFilters ? (
                          <Button
                            className="flex-none bg-(--status-inactive) text-white transition-all duration-200 hover:brightness-110 hover:shadow-md active:scale-95"
                            onClick={() => {
                                setStudentSearchQuery('');
                                setRemarksFilter('all');
                            }}
                            title="Clear Filters"
                          >
                            Clear Filters
                          </Button>
                        ) : null}

                        <span className="ml-auto rounded-md bg-white px-3 py-2 text-sm font-semibold">
                          Curriculum: {selectedClass.curriculum_name || 'Not Assigned'}
                        </span>
                      </div>

                      <div className="flex gap-3 flex-wrap justify-center md:justify-start">
                        {!isViewOnlyAdviserClass && (
                          <Button 
                            className="bg-(--button-green) hover:bg-green-700 text-white"
                            onClick={() => setIsImportWorkbookModalOpen(true)}
                          >
                            <Upload className="mr-2 h-4 w-4" />
                            Import Grades & Attendance (.xlsx)
                          </Button>
                        )}
                        <Button 
                          className="bg-(--button-green) hover:bg-green-700 text-white"
                          onClick={() => setIsViewScheduleModalOpen(true)}
                        >
                          <CalendarDays className="mr-2 h-4 w-4" />
                          View Current Class Schedule
                        </Button>
                        <Button 
                          className="bg-(--button-green) hover:bg-green-700 text-white"
                          onClick={handleExportAllQuartersGrades}
                          disabled={isExportingClassGrades}
                        >
                          {isExportingClassGrades ? (
                            <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                          ) : (
                            <Download className="mr-2 h-4 w-4" />
                          )}
                          {isExportingClassGrades ? 'Exporting Grade Sheet...' : 'Export Quarterly Grade Sheet (.zip)'}
                        </Button>
                        {isViewOnlyAdviserClass && (
                          <>
                            <Button
                              className="bg-(--button-green) hover:bg-green-700 text-white"
                              onClick={() => setIsImportAttendanceModalOpen(true)}
                            >
                              <Upload className="mr-2 h-4 w-4" />
                              Upload Attendance Sheet (.xlsx)
                            </Button>
                            <Button
                              className="bg-(--navbar-bg) hover:bg-yellow-300 text-black"
                              onClick={() => void handleDownloadAttendanceTemplate()}
                              disabled={isDownloadingClassTemplate}
                            >
                              {isDownloadingClassTemplate ? (
                                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                              ) : (
                                <Download className="mr-2 h-4 w-4" />
                              )}
                              {isDownloadingClassTemplate ? 'Downloading Template...' : 'Download Attendance Template (.xlsx)'}
                            </Button>
                          </>
                        )}
                        {!isViewOnlyAdviserClass && (
                          <>
                            <Button 
                              className="bg-(--navbar-bg) hover:bg-yellow-300 text-black"
                              onClick={() => void handleDownloadTemplate()}
                              disabled={isDownloadingClassTemplate}
                            >
                              {isDownloadingClassTemplate ? (
                                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                              ) : (
                                <Download className="mr-2 h-4 w-4" />
                              )}
                              {isDownloadingClassTemplate ? 'Downloading Template...' : 'Download Grades & Attendance Template (.xlsx)'}
                            </Button>
                          </>
                        )}
                      </div>

                      {!isViewOnlyAdviserClass && <GradeUploadNotice />}

                      <div className="bg-white rounded-lg border border-gray-200">
                        <div className="max-h-[calc(100vh-250px)] overflow-x-auto overflow-y-auto">
                          <table className="w-full min-w-150">
                            <thead className="bg-gray-100">
                              <tr>
                                <th className="px-6 py-3 text-left text-sm font-bold text-gray-900 uppercase tracking-wider">
                                  LRN
                                </th>
                                <th className="px-6 py-3 text-center text-sm font-bold text-gray-900 uppercase tracking-wider">
                                  Student Name
                                </th>
                                <th className="px-6 py-3 text-center text-sm font-bold text-gray-900 uppercase tracking-wider">
                                  Final Average Grade
                                </th>
                                <th className="px-6 py-3 text-center text-sm font-bold text-gray-900 uppercase tracking-wider">
                                  Remarks
                                </th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-gray-200">
                              {isLoadingStudents ? (
                                <tr>
                                  <td colSpan={4} className="px-6 py-8 text-center text-gray-500">
                                    Loading students...
                                  </td>
                                </tr>
                              ) : filteredStudents.length > 0 ? (
                                classPager.pageItems.map((student) => (
                                  <tr 
                                    key={student.student_id}
                                    className="hover:bg-gray-50 cursor-pointer"
                                    onClick={() => handleSelectStudent(student)}
                                  >                                    <td className="px-6 py-4 whitespace-nowrap text-sm text-left text-gray-900">
                                      {student.lrn_number}
                                    </td>

                                    <td className="px-6 py-4 whitespace-nowrap text-sm text-center text-gray-900">
                                      {student.name}
                                    </td>
                                    <td className="px-6 py-4 whitespace-nowrap text-sm text-center text-gray-900">
                                      {student.finalAvgGrade}
                                    </td>
                                    <td className="px-6 py-4 whitespace-nowrap text-sm text-center">
                                      <span className={`font-semibold ${
                                        student.remarks === 'PASSED' 
                                          ? 'text-(--button-green)' 
                                          : student.remarks === 'FAILED' 
                                          ? 'text-(--status-denied)' 
                                          : 'text-gray-500'
                                      }`}>
                                        {student.remarks}
                                      </span>
                                    </td>
                                  </tr>
                                ))
                              ) : (
                                <tr>
                                  <td colSpan={4} className="px-6 py-8 text-center text-gray-500">
                                    No students found for this class
                                  </td>
                                </tr>
                              )}
                            </tbody>
                          </table>
                        </div>
                        <TablePager {...classPager} />
                      </div>
                    </>
                  )}
                  </TabsContent>

                  <TabsContent value="quarterly" className="flex-1 p-4 md:p-6 space-y-4 mt-0 overflow-y-auto">
                    <Button
                      className="bg-(--button-green) hover:bg-green-700 text-white"
                      onClick={() => {
                        setSelectedClass(null);
                        setSelectedStudent(null);
                      }}
                    >
                      <ArrowLeft className="mr-2 h-4 w-4" />
                      Back
                    </Button>
                    <QuarterlyAverages classId={selectedClass.clist_id} />
                  </TabsContent>

                  <TabsContent value="summary" className="flex-1 overflow-y-auto">
                    <ClassSummary students={studentsForSelectedClass} />
                  </TabsContent>
                </Tabs>
              </div>
            ) : (
              <div className="flex items-center justify-center h-full">
                <p className="text-gray-500 text-lg text-center px-4">
                  Please select a class from the left panel to view students
                </p>
              </div>
            )
          )}

          {/* SUBJECT TAB - WITH TABS */}
          {activeTab === 'subject' && (
            selectedSubject ? (
              <div className="h-full flex flex-col w-full">
                <Tabs 
                  defaultValue="students" 
                  className="w-full h-full flex flex-col"
                >
                  <TabsList className="w-full rounded-none rounded-t-xl bg-white p-0 border-b border-gray-200">
                    <TabsTrigger value="students" className="flex-1 rounded-none data-[state=active]:bg-(--div-bg)">
                      Student List
                    </TabsTrigger>
                    <TabsTrigger value="summary" className="flex-1 rounded-none data-[state=active]:bg-(--div-bg)">
                      Subject Summary
                    </TabsTrigger>
                  </TabsList>

                  {/* Student List Tab */}
                  <TabsContent value="students" className="flex-1 p-4 md:p-6 space-y-4 mt-0 overflow-y-auto">
                    {selectedStudent ? (
                      <StudentGrades
                        student={selectedStudent}
                        onBack={() => setSelectedStudent(null)}
                        subjectFilter={{
                          srecord_id: selectedSubject.srecord_id,
                          subject_name: selectedSubject.subject_name,
                        }}
                        isLoading={isLoadingStudentDetail}
                      />
                    ) : (
                    <>
                    <div className="flex gap-3 flex-wrap items-center justify-center md:justify-start">
                      <Button 
                        className="bg-(--button-green) hover:bg-green-700 text-white"
                        onClick={() => {
                          setSelectedSubject(null);
                          setRemarksFilter('all');
                          setStudentSearchQuery('');
                          setSelectedStudent(null);
                        }}
                      >
                        <ArrowLeft className="mr-2 h-4 w-4" />
                        Back
                      </Button>
                      
                      <div className="relative flex-1 md:flex-none w-full md:max-w-md min-w-50">
                        <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 text-gray-400 h-4 w-4" />
                        <Input aria-label="Search LRN or student name"
                          type="text"
                          placeholder="Search LRN or student name..."
                          value={studentSearchQuery}
                          onChange={(e) => setStudentSearchQuery(e.target.value)}
                          className="pl-10 bg-white border-none"
                        />
                      </div>

                      <Select value={remarksFilter} onValueChange={setRemarksFilter}>
                        <SelectTrigger className="bg-(--navbar-bg) border-none font-semibold w-37.5">
                          <SelectValue placeholder="Remarks" />
                        </SelectTrigger>
                        <SelectContent className="bg-(--navbar-bg) border-none font-semibold w-37.5">
                          <SelectItem value="all">All Remarks</SelectItem>
                          <SelectItem value="PASSED">Passed</SelectItem>
                          <SelectItem value="FAILED">Failed</SelectItem>
                          <SelectItem value="N/A">N/A</SelectItem>
                        </SelectContent>
                      </Select>

                      {hasActiveStudentFilters ? (
                        <Button
                            className="flex-none bg-(--status-inactive) text-white transition-all duration-200 hover:brightness-110 hover:shadow-md active:scale-95"
                            onClick={() => {
                                setStudentSearchQuery('');
                                setRemarksFilter('all');
                            }}
                            title="Clear Filters"
                          >
                            Clear Filters
                          </Button>
                      ) : null}
                    </div>

                    <div className="flex gap-3 flex-wrap justify-center md:justify-start">
                      <Button 
                        className="bg-(--button-green) hover:bg-green-700 text-white"
                        onClick={() => setIsImportWorkbookModalOpen(true)}
                        disabled={!selectedSubject?.classListIds?.[0]}
                      >
                        <Upload className="mr-2 h-4 w-4" />
                        Import Subject Grades (.xlsx)
                      </Button>
                      <Button 
                        className="bg-(--navbar-bg) hover:bg-yellow-300 text-black"
                        onClick={() => void handleDownloadTemplate()}
                        disabled={isDownloadingClassTemplate}
                      >
                        {isDownloadingClassTemplate ? (
                          <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                        ) : (
                          <Download className="mr-2 h-4 w-4" />
                        )}
                        {isDownloadingClassTemplate ? 'Downloading Template...' : 'Download Grades Template (.xlsx)'}
                      </Button>
                    </div>

                    <GradeUploadNotice />

                    <div className="bg-white rounded-lg overflow-y-auto border border-gray-200">
                      <div className="overflow-x-auto">
                        <table className="w-full min-w-150">
                          <thead className="bg-gray-100">
                            <tr>
                              <th className="px-6 py-3 text-left text-sm font-bold text-gray-900 uppercase tracking-wider">
                                LRN
                              </th>
                              <th className="px-6 py-3 text-center text-sm font-bold text-gray-900 uppercase tracking-wider">
                                Student Name
                              </th>
                              <th className="px-6 py-3 text-center text-sm font-bold text-gray-900 uppercase tracking-wider">
                                Final Average Grade
                              </th>
                              <th className="px-6 py-3 text-center text-sm font-bold text-gray-900 uppercase tracking-wider">
                                Remarks
                              </th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-gray-200">
                            {isLoadingStudents ? (
                              <tr>
                                <td colSpan={4} className="px-6 py-8 text-center text-gray-500">
                                  Loading students...
                                </td>
                              </tr>
                            ) : filteredSubjectStudents.length > 0 ? (
                              subjectPager.pageItems.map((student) => (
                                <tr
                                  key={student.id}
                                  className="hover:bg-gray-50 cursor-pointer"
                                  onClick={() => {
                                    const matchingStudent = studentsForSelectedSubject.find(
                                      (subjectStudent) => subjectStudent.student_id === student.id
                                    );

                                    if (matchingStudent) {
                                      handleSelectStudent(matchingStudent);
                                    }
                                  }}
                                >                                  <td className="px-6 py-4 whitespace-nowrap text-sm text-left text-gray-900">
                                    {student.lrn}
                                  </td>

                                  <td className="px-6 py-4 whitespace-nowrap text-sm text-center text-gray-900">
                                    {student.name}
                                  </td>
                                  <td className="px-6 py-4 whitespace-nowrap text-sm text-center text-gray-900">
                                    {student.finalAvgGrade}
                                  </td>
                                  <td className="px-6 py-4 whitespace-nowrap text-sm text-center">
                                    <span className={`font-semibold ${
                                      student.remarks === 'PASSED' 
                                        ? 'text-(--button-green)' 
                                        : student.remarks === 'FAILED' 
                                        ? 'text-(--status-denied)' 
                                        : 'text-gray-500'
                                    }`}>
                                      {student.remarks}
                                    </span>
                                  </td>
                                </tr>
                              ))
                            ) : (
                              <tr>
                                <td colSpan={4} className="px-6 py-8 text-center text-gray-500">
                                  No students found for this subject
                                </td>
                              </tr>
                            )}
                          </tbody>
                        </table>
                      </div>
                      <TablePager {...subjectPager} />
                    </div>
                    </>
                    )}
                  </TabsContent>

                  {/* Subject Summary Tab */}
                  <TabsContent value="summary" className="flex-1 overflow-y-auto">
                    <SubjectSummary 
                      subject={selectedSubject} 
                      students={studentsForSelectedSubject} 
                    />
                  </TabsContent>
                </Tabs>
              </div>
            ) : (
              <div className="flex items-center justify-center h-full">
                <p className="text-gray-500 text-lg text-center px-4">
                  Please select a subject to view details
                </p>
              </div>
            )
          )}
        </div>
      </div>
      {/* File Upload Modals */}
      {/* Class Grades */}
      <FileUploadModal
        isOpen={isImportWorkbookModalOpen}
        onClose={() => setIsImportWorkbookModalOpen(false)}
        onUpload={handleImportWorkbook}
        title={`Import ${activeTab === 'subject' ? 'Subject Grades' : 'Grades and Attendance'}`}
        acceptedFileTypes={['.xlsx']}
        maxSizeMB={5}
      />

      <FileUploadModal
        isOpen={isImportAttendanceModalOpen}
        onClose={() => setIsImportAttendanceModalOpen(false)}
        onUpload={handleImportAttendance}
        title="Upload Attendance Sheet"
        acceptedFileTypes={['.xlsx']}
        maxSizeMB={5}
      />

      <ImportResultModal
        isOpen={Boolean(importSummary)}
        onClose={() => setImportSummary(null)}
        summary={importSummary}
      />

      <ViewScheduleModal
        isOpen={isViewScheduleModalOpen}
        onClose={() => setIsViewScheduleModalOpen(false)}
        classId={selectedClass?.clist_id}
        className={selectedClass ? `${selectedClass.grade} - ${selectedClass.section_name}` : undefined}
      />
    </div>
  );
};
