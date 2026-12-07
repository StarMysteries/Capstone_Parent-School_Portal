import { AboutChildNavbar } from "@/components/parent/AboutChildNavbar";
import { NavbarParent } from "@/components/parent/NavbarParent";
import { ChevronDown, Loader2 } from "lucide-react";
import { useState, useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { schoolKeys, useUserScope } from "@/lib/queryKeys.school";
import { useQueryErrorFeedback } from "@/lib/useQueryErrorFeedback";

const EMPTY_GRADES: ChildGradeRow[] = [];
const EMPTY_ATTENDANCE: ChildAttendanceRow[] = [];
import { useParentStore } from "@/lib/store/parentStore";
import { parentsApi, type ParentChild, type ChildGradeRow, type ChildAttendanceRow } from "@/lib/api/parentsApi";
import { useNavigate } from "react-router-dom";

export const QuarterlyGrades = () => {
  const navigate = useNavigate();
  const { activeChild, children, setActiveChild } = useParentStore();
  const [isDropdownOpen, setIsDropdownOpen] = useState(false);
  const scope = useUserScope();

  useEffect(() => {
    if (!activeChild) navigate("/parentview");
  }, [activeChild, navigate]);

  const academicQ = useQuery({
    queryKey: schoolKeys.parent.grades(scope, { studentId: activeChild?.student_id }),
    queryFn: async () => {
      const [gradesRes, attendanceRes] = await Promise.all([
        parentsApi.getChildGrades(activeChild!.student_id),
        parentsApi.getChildAttendance(activeChild!.student_id),
      ]);
      return { grades: gradesRes.data, attendance: attendanceRes.data };
    },
    enabled: !!activeChild && scope.userId !== null,
  });
  useQueryErrorFeedback(academicQ.error, "Failed to load grades");
  const grades = academicQ.data?.grades ?? EMPTY_GRADES;
  const attendance = academicQ.data?.attendance ?? EMPTY_ATTENDANCE;
  const loading = academicQ.isFetching;

  const otherChildren = children.filter(
    (child) => child.student_id !== activeChild?.student_id && (child.status === "VERIFIED" || child.status === "ENROLLED")
  );

  const handleSelectChild = (child: ParentChild) => {
    setActiveChild(child);
    setIsDropdownOpen(false);
  };

  const gradingScale = [
    { description: "Outstanding", scale: "90 - 100", remarks: "Passed" },
    { description: "Very Satisfactory", scale: "85 - 89", remarks: "Passed" },
    { description: "Satisfactory", scale: "80 - 84", remarks: "Passed" },
    { description: "Fairly Satisfactory", scale: "75 - 79", remarks: "Passed" },
    { description: "Did Not Meet Expectations", scale: "Below 75", remarks: "Failed" },
  ];

  if (!activeChild) return null;

  // Calculate General Average
  const generalAverage = grades.length > 0 
    ? (grades.reduce((sum, g) => sum + (g.avg_grade || 0), 0) / grades.length).toFixed(2)
    : "-";

  const attendanceMonths = [
    "Jun", "Jul", "Aug", "Sept", "Oct", "Nov", "Dec", "Jan", "Feb", "Mar"
  ];

  const getAttendanceForMonth = (monthName: string, type: "school_days" | "days_present" | "days_absent") => {
    const record = attendance.find(a => a.month === monthName);
    return record ? record[type] : "";
  };

  const calculateTotalAttendance = (type: "school_days" | "days_present" | "days_absent") => {
    return attendance.reduce((sum, a) => sum + (a[type] || 0), 0);
  };

  return (
    <div className="min-h-screen bg-white">
      <NavbarParent />
      <AboutChildNavbar activeTab="quarterly-grades" />

      <main className="mx-auto max-w-7xl px-3 pb-12 pt-4 md:px-6 md:pt-6">
        {/* Student Information */}
        <section className="mb-6 rounded-xl border-2 border-gray-300 bg-white p-4 shadow-sm md:p-6">
          <h2 className="mb-4 text-xl font-bold md:text-2xl">Student Information</h2>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-[2fr_1fr]">
            <div className="space-y-2 break-words">
              <p className="text-base md:text-lg">
                <span className="font-semibold">Student Name:</span> {activeChild.fname} {activeChild.lname}
              </p>
              <p className="text-base md:text-lg">
                <span className="font-semibold">LRN:</span> {activeChild.lrn_number}
              </p>
            </div>
            <div className="space-y-2 break-words">
              <p className="text-base md:text-lg">
                <span className="font-semibold">Grade Level & Section:</span>{" "}
                {activeChild.grade_level?.grade_level} - {activeChild.section?.section_name || "N/A"}
              </p>
              <p className="text-base md:text-lg">
                <span className="font-semibold">School Year:</span> {activeChild.syear_start} - {activeChild.syear_end}
              </p>
            </div>
          </div>
          {otherChildren.length > 0 && (
            <div className="mt-4 flex md:justify-end">
              <div className="relative w-full md:w-auto">
                <button
                  type="button"
                  onClick={() => setIsDropdownOpen(!isDropdownOpen)}
                  className="flex items-center min-h-11 w-full justify-between gap-2 rounded-lg border border-gray-400 bg-white px-4 py-2 text-base md:w-auto md:justify-start md:text-lg font-medium transition-colors hover:bg-gray-50"
                >
                  Switch to another child
                  <ChevronDown className={`h-5 w-5 transition-transform ${isDropdownOpen ? 'rotate-180' : ''}`} />
                </button>
                {isDropdownOpen && (
                  <div className="absolute right-0 mt-2 w-full md:w-80 rounded-lg border border-gray-300 bg-white shadow-lg z-10">
                    {otherChildren.map((child: ParentChild) => (
                      <button
                        key={child.student_id}
                        type="button"
                        onClick={() => handleSelectChild(child)}
                        className="block min-h-11 w-full whitespace-normal break-words px-4 py-3 text-left text-base md:text-lg hover:bg-gray-100 transition-colors first:rounded-t-lg last:rounded-b-lg"
                      >
                        {child.fname} {child.lname}{child.syear_start && child.syear_end ? ` (${child.syear_start}-${child.syear_end})` : ""}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </section>

        {loading ? (
          <div className="flex justify-center items-center h-48 md:h-96">
            <Loader2 className="h-16 w-16 animate-spin text-green-600" />
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            {/* Quarterly Grades */}
            <section className="rounded-xl border-2 border-gray-300 bg-white p-4 shadow-sm md:p-6">
              <h2 className="mb-4 text-xl font-bold md:text-2xl">Quarterly Grades</h2>
              <div className="md:hidden">
                {grades.length > 0 ? (
                  <>
                    <ul className="space-y-3">
                      {grades.map((row, index) => (
                        <li key={index} className="rounded-lg border border-gray-300 p-3">
                          <p className="break-words font-bold">{row.subject_record?.subject?.name || row.subject_record?.subject_name}</p>
                          <dl className="mt-2 grid grid-cols-4 gap-2 text-center text-sm">
                            {([["Q1", row.q1_grade], ["Q2", row.q2_grade], ["Q3", row.q3_grade], ["Q4", row.q4_grade]] as const).map(([label, val]) => (
                              <div key={label}>
                                <dt className="text-xs text-gray-500">{label}</dt>
                                <dd>{val || "-"}</dd>
                              </div>
                            ))}
                          </dl>
                          <dl className="mt-2 space-y-1 border-t border-gray-200 pt-2 text-sm">
                            <div className="flex justify-between gap-2">
                              <dt>Final Grade</dt>
                              <dd className="font-semibold">{row.avg_grade || "-"}</dd>
                            </div>
                            <div className="flex justify-between gap-2">
                              <dt>Remarks</dt>
                              <dd className="font-semibold">{row.remarks || "-"}</dd>
                            </div>
                          </dl>
                        </li>
                      ))}
                    </ul>
                    <div className="mt-3 rounded-lg border border-gray-300 bg-gray-100 p-3 text-sm font-bold">
                      <p className="mb-1">General Average</p>
                      <div className="flex justify-between gap-2">
                        <span>{generalAverage}</span>
                        <span>{Number(generalAverage) >= 75 ? "PASSED" : Number(generalAverage) > 0 ? "FAILED" : "-"}</span>
                      </div>
                    </div>
                  </>
                ) : (
                  <div className="rounded-lg border border-gray-300 px-2 py-8 text-center text-gray-500">
                    No grade records found.
                  </div>
                )}
              </div>
              <div className="hidden overflow-x-auto md:block">
                <table className="w-full min-w-[420px] border-collapse text-center text-sm">
                  <thead>
                    <tr className="bg-gray-100">
                      <th className="border border-gray-400 px-2 py-2 text-base font-semibold">Learning Areas</th>
                      <th className="border border-gray-400 px-2 py-2 font-semibold">Q1</th>
                      <th className="border border-gray-400 px-2 py-2 font-semibold">Q2</th>
                      <th className="border border-gray-400 px-2 py-2 font-semibold">Q3</th>
                      <th className="border border-gray-400 px-2 py-2 font-semibold">Q4</th>
                      <th className="border border-gray-400 px-2 py-2 font-semibold">Final Grade</th>
                      <th className="border border-gray-400 px-2 py-2 font-semibold">Remarks</th>
                    </tr>
                  </thead>
                  <tbody>
                    {grades.length > 0 ? (
                      grades.map((row, index) => (
                        <tr key={index} className="hover:bg-gray-50">
                          <td className="border border-gray-400 px-2 py-2 text-left">{row.subject_record?.subject?.name || row.subject_record?.subject_name}</td>
                          <td className="border border-gray-400 px-2 py-2">{row.q1_grade || "-"}</td>
                          <td className="border border-gray-400 px-2 py-2">{row.q2_grade || "-"}</td>
                          <td className="border border-gray-400 px-2 py-2">{row.q3_grade || "-"}</td>
                          <td className="border border-gray-400 px-2 py-2">{row.q4_grade || "-"}</td>
                          <td className="border border-gray-400 px-2 py-2 font-semibold">{row.avg_grade || "-"}</td>
                          <td className="border border-gray-400 px-2 py-2 font-semibold">{row.remarks || "-"}</td>
                        </tr>
                      ))
                    ) : (
                      <tr>
                        <td colSpan={7} className="border border-gray-400 px-2 py-8 text-center text-gray-500">
                          No grade records found.
                        </td>
                      </tr>
                    )}
                    {grades.length > 0 && (
                      <tr className="bg-gray-100 font-bold">
                        <td className="border border-gray-400 px-2 py-2 text-left">General Average</td>
                        <td className="border border-gray-400 px-2 py-2" colSpan={4}></td>
                        <td className="border border-gray-400 px-2 py-2">{generalAverage}</td>
                        <td className="border border-gray-400 px-2 py-2">
                          {Number(generalAverage) >= 75 ? "PASSED" : Number(generalAverage) > 0 ? "FAILED" : "-"}
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </section>

            {/* Attendance Records */}
            <section className="rounded-xl border-2 border-gray-300 bg-white p-4 shadow-sm md:p-6">
              <h2 className="mb-4 text-xl font-bold md:text-2xl">Attendance Records</h2>
              <table className="w-full border-collapse text-center text-sm md:hidden">
                <thead>
                  <tr className="bg-gray-100">
                    <th className="border border-gray-400 px-2 py-2 font-semibold">Month</th>
                    <th className="border border-gray-400 px-2 py-2 font-semibold">School Days</th>
                    <th className="border border-gray-400 px-2 py-2 font-semibold">Present</th>
                    <th className="border border-gray-400 px-2 py-2 font-semibold">Absent</th>
                  </tr>
                </thead>
                <tbody>
                  {attendanceMonths.map(m => (
                    <tr key={m}>
                      <td className="border border-gray-400 px-2 py-2 text-left font-semibold">{m}</td>
                      <td className="border border-gray-400 px-2 py-2">{getAttendanceForMonth(m, "school_days")}</td>
                      <td className="border border-gray-400 px-2 py-2">{getAttendanceForMonth(m, "days_present")}</td>
                      <td className="border border-gray-400 px-2 py-2">{getAttendanceForMonth(m, "days_absent")}</td>
                    </tr>
                  ))}
                  <tr className="bg-gray-100 font-bold">
                    <td className="border border-gray-400 px-2 py-2 text-left">Total</td>
                    <td className="border border-gray-400 px-2 py-2">{calculateTotalAttendance("school_days")}</td>
                    <td className="border border-gray-400 px-2 py-2">{calculateTotalAttendance("days_present")}</td>
                    <td className="border border-gray-400 px-2 py-2">{calculateTotalAttendance("days_absent")}</td>
                  </tr>
                </tbody>
              </table>
              <div className="hidden overflow-x-auto md:block">
                <table className="w-full min-w-[420px] border-collapse text-center text-xs sm:text-sm">
                  <thead>
                    <tr className="bg-gray-100">
                      <th className="border border-gray-400 px-1 py-2 font-semibold">Months</th>
                      {attendanceMonths.map(m => (
                        <th key={m} className="border border-gray-400 px-1 py-2 font-semibold text-[10px] sm:text-xs">{m}</th>
                      ))}
                      <th className="border border-gray-400 px-1 py-2 font-semibold">Total</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <td className="border border-gray-400 px-1 py-2 text-left font-semibold">School Days</td>
                      {attendanceMonths.map(m => (
                        <td key={m} className="border border-gray-400 px-1 py-2">{getAttendanceForMonth(m, "school_days")}</td>
                      ))}
                      <td className="border border-gray-400 px-1 py-2 font-semibold">{calculateTotalAttendance("school_days")}</td>
                    </tr>
                    <tr>
                      <td className="border border-gray-400 px-1 py-2 text-left font-semibold">Days Present</td>
                      {attendanceMonths.map(m => (
                        <td key={m} className="border border-gray-400 px-1 py-2">{getAttendanceForMonth(m, "days_present")}</td>
                      ))}
                      <td className="border border-gray-400 px-1 py-2 font-semibold">{calculateTotalAttendance("days_present")}</td>
                    </tr>
                    <tr>
                      <td className="border border-gray-400 px-1 py-2 text-left font-semibold">Times Absent</td>
                      {attendanceMonths.map(m => (
                        <td key={m} className="border border-gray-400 px-1 py-2">{getAttendanceForMonth(m, "days_absent")}</td>
                      ))}
                      <td className="border border-gray-400 px-1 py-2 font-semibold">{calculateTotalAttendance("days_absent")}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
              <p className="mt-4 text-xs text-gray-500 italic">Attendance records are updated by the class adviser monthly.</p>
            </section>
          </div>
        )}

        {/* Grading Scale & Remarks */}
        <section className="mt-6 rounded-xl border-2 border-gray-300 bg-white p-4 shadow-sm md:p-6">
          <h2 className="mb-4 text-xl font-bold md:text-2xl">Grading Scale & Remarks</h2>
          <table className="w-full border-collapse text-center text-sm md:hidden">
            <thead>
              <tr className="bg-gray-100">
                <th className="border border-gray-400 px-2 py-2 font-semibold">Description</th>
                <th className="border border-gray-400 px-2 py-2 font-semibold">Grading Scale</th>
                <th className="border border-gray-400 px-2 py-2 font-semibold">Remarks</th>
              </tr>
            </thead>
            <tbody>
              {gradingScale.map((row, index) => (
                <tr key={index}>
                  <td className="border border-gray-400 px-2 py-2 text-left">{row.description}</td>
                  <td className="border border-gray-400 px-2 py-2">{row.scale}</td>
                  <td className="border border-gray-400 px-2 py-2 font-semibold">{row.remarks}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full min-w-[560px] border-collapse text-center">
              <thead>
                <tr className="bg-gray-100">
                  <th className="border border-gray-400 px-4 py-3 text-base font-semibold">Description</th>
                  <th className="border border-gray-400 px-4 py-3 text-base font-semibold">Grading Scale</th>
                  <th className="border border-gray-400 px-4 py-3 text-base font-semibold">Remarks</th>
                </tr>
              </thead>
              <tbody>
                {gradingScale.map((row, index) => (
                  <tr key={index} className="hover:bg-gray-50">
                    <td className="border border-gray-400 px-4 py-3 text-left">{row.description}</td>
                    <td className="border border-gray-400 px-4 py-3">{row.scale}</td>
                    <td className="border border-gray-400 px-4 py-3 font-semibold">{row.remarks}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </main>
    </div>
  );
};
