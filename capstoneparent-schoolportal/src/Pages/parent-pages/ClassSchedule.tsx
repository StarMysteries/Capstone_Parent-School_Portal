import { AboutChildNavbar } from "@/components/parent/AboutChildNavbar";
import { NavbarParent } from "@/components/parent/NavbarParent";
import { ChevronDown, Loader2 } from "lucide-react";
import { useState, useEffect } from "react";
import { useParentStore } from "@/lib/store/parentStore";
import { parentsApi, type ParentChild } from "@/lib/api/parentsApi";
import { useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { schoolKeys, useUserScope } from "@/lib/queryKeys.school";
import { useQueryErrorFeedback } from "@/lib/useQueryErrorFeedback";
import { ClassScheduleTable, type ScheduledSubject } from "@/components/general/ClassScheduleTable";

export const ClassSchedule = () => {
  const navigate = useNavigate();
  const { activeChild, children, setActiveChild } = useParentStore();
  const [isDropdownOpen, setIsDropdownOpen] = useState(false);
  const scope = useUserScope();

  useEffect(() => {
    if (!activeChild) navigate("/parentview");
  }, [activeChild, navigate]);

  const scheduleQ = useQuery({
    queryKey: schoolKeys.parent.schedule(scope, { studentId: activeChild?.student_id }),
    queryFn: async () => (await parentsApi.getChildSchedule(activeChild!.student_id)).data,
    enabled: !!activeChild && scope.userId !== null,
  });
  useQueryErrorFeedback(scheduleQ.error, "Failed to load class schedule");
  const schedule = scheduleQ.data ?? null;
  const loading = scheduleQ.isFetching;

  const otherChildren = children.filter(
    (child) => child.student_id !== activeChild?.student_id && (child.status === "VERIFIED" || child.status === "ENROLLED")
  );

  const handleSelectChild = (child: ParentChild) => {
    setActiveChild(child);
    setIsDropdownOpen(false);
  };
  if (!activeChild) return null;

  return (
    <div className="min-h-screen bg-white">
      <NavbarParent />
      <AboutChildNavbar activeTab="class-schedule" />

      <main className="mx-auto max-w-7xl px-6 pb-12 pt-6">
        {/* Student Information */}
        <section className="mb-6 rounded-xl border-2 border-gray-300 bg-white p-6 shadow-sm">
          <h2 className="mb-4 text-2xl font-bold">Student Information</h2>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-[2fr_1fr]">
            <div className="space-y-2">
              <p className="text-lg">
                <span className="font-semibold">Student Name:</span> {activeChild.fname} {activeChild.lname}
              </p>
              <p className="text-lg">
                <span className="font-semibold">LRN:</span> {activeChild.lrn_number}
              </p>
            </div>
            <div className="space-y-2">
              <p className="text-lg">
                <span className="font-semibold">Grade Level & Section:</span>{" "}
                {activeChild.grade_level?.grade_level} - {schedule?.section?.section_name || activeChild.section?.section_name || "N/A"}
              </p>
              <p className="text-lg">
                <span className="font-semibold">School Year:</span> {activeChild.syear_start} - {activeChild.syear_end}
              </p>
            </div>
          </div>
          {otherChildren.length > 0 && (
            <div className="mt-4 flex justify-end">
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setIsDropdownOpen(!isDropdownOpen)}
                  className="flex items-center gap-2 rounded-lg border border-gray-400 bg-white px-4 py-2 text-lg font-medium transition-colors hover:bg-gray-50"
                >
                  Switch to another child
                  <ChevronDown className={`h-5 w-5 transition-transform ${isDropdownOpen ? 'rotate-180' : ''}`} />
                </button>
                {isDropdownOpen && (
                  <div className="absolute right-0 mt-2 w-64 rounded-lg border border-gray-300 bg-white shadow-lg z-10">
                    {otherChildren.map((child: ParentChild) => (
                      <button
                        key={child.student_id}
                        type="button"
                        onClick={() => handleSelectChild(child)}
                        className="block w-full px-4 py-3 text-left text-lg hover:bg-gray-100 transition-colors first:rounded-t-lg last:rounded-b-lg"
                      >
                        {child.fname} {child.lname}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </section>

        {/* Class Schedule */}
        <section className="rounded-xl border-2 border-gray-300 bg-white p-6 shadow-sm">
          <div className="mb-6">
            <h2 className="text-2xl font-bold">Class Schedule</h2>
          </div>
          
          {loading ? (
            <div className="flex justify-center py-12">
              <Loader2 className="h-10 w-10 animate-spin text-green-600" />
            </div>
          ) : (
            <ClassScheduleTable
              subjects={(schedule?.subject_records ?? []).map(
                (entry: { subject_record: ScheduledSubject }) => entry.subject_record,
              )}
              breaks={schedule?.breaks}
            />
          )}
        </section>
      </main>
    </div>
  );
};
