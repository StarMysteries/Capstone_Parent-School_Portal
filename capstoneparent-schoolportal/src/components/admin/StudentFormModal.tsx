import React from "react";
import { Button } from "../ui/button";
import { Modal } from "../ui/modal";
import { FormInputError } from "../ui/FormInputError";
import type { GradeLevel, StudentStatus } from "@/lib/api/types";

export interface StudentFormData {
  firstName: string;
  lastName: string;
  sex: "" | "M" | "F";
  lrn: string;
  gradeLevelId: string;
  status: "" | StudentStatus;
  schoolYearStart: string;
  schoolYearEnd: string;
}

interface StudentFormModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSubmit: () => void;
  title: string;
  submitLabel: string;
  formData: StudentFormData;
  setFormData: React.Dispatch<React.SetStateAction<StudentFormData>>;
  gradeLevels: GradeLevel[];
  isSubmitting?: boolean;
  canEditStatus?: boolean;
  errors?: Partial<Record<keyof StudentFormData, string>>;
  /** Edit mode, student has several school-year records: tabs to pick which one is edited. */
  records?: Array<{ student_id: number; syear_start: number; syear_end: number }>;
  selectedRecordId?: number;
  onSelectRecord?: (studentId: number) => void;
}

// Names accept letters, spaces, hyphens, apostrophes and periods only.
const stripNonLetters = (value: string) => value.replace(/[^\p{L}\s.'-]/gu, "");

export const StudentFormModal = ({
  isOpen,
  onClose,
  onSubmit,
  title,
  submitLabel,
  formData,
  setFormData,
  gradeLevels,
  isSubmitting = false,
  canEditStatus = true,
  errors = {},
  records = [],
  selectedRecordId,
  onSelectRecord,
}: StudentFormModalProps) => {
  const currentYear = new Date().getFullYear();
  // No past years; an existing older value stays so edits keep showing it.
  const existingStart = Number.parseInt(formData.schoolYearStart, 10);
  const firstYear = Number.isNaN(existingStart) ? currentYear : Math.min(currentYear, existingStart);
  const yearOptions = Array.from({ length: currentYear + 11 - firstYear + 1 }, (_, i) =>
    String(firstYear + i)
  );
  const startYearOptions = yearOptions.filter(
    (year) =>
      (Number.parseInt(year, 10) >= currentYear && Number.parseInt(year, 10) <= currentYear + 10) ||
      year === formData.schoolYearStart
  );
  const parsedSchoolYearStart = Number.parseInt(formData.schoolYearStart, 10);
  const endYearOptions = Number.isNaN(parsedSchoolYearStart)
    ? yearOptions
    : yearOptions.filter((year) => Number.parseInt(year, 10) > parsedSchoolYearStart);

  const getFieldClassName = (fieldName: keyof StudentFormData) => {
    const errorState = errors[fieldName]
      ? "border-red-500 focus:ring-red-500/50 shadow-[0_0_10px_rgba(239,68,68,0.1)]"
      : "border-black focus:ring-(--button-green)";
    return `w-full rounded-md border-2 px-4 py-3 text-lg placeholder-gray-400 focus:outline-none focus:ring-2 transition-all ${errorState}`;
  };

  const renderError = (fieldName: keyof StudentFormData) => (
    <FormInputError message={errors[fieldName]} />
  );

  return (
    <Modal isOpen={isOpen} onClose={onClose} title={title} isLoading={isSubmitting}>
      <fieldset disabled={isSubmitting} className="space-y-4 border-0 p-0 m-0 min-w-0">
        {records.length > 1 && onSelectRecord && (
          <div role="tablist" aria-label="School year record to edit" className="space-y-2">
            <p className="text-sm font-semibold text-gray-800">
              This student has {records.length} school-year records. Pick the one to edit:
            </p>
            <div className="flex flex-wrap gap-2">
              {records.map((record) => {
                const active = record.student_id === selectedRecordId;
                return (
                  <button
                    key={record.student_id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => !active && onSelectRecord(record.student_id)}
                    className={`rounded-full border-2 border-black px-4 py-1.5 font-semibold transition-colors disabled:cursor-not-allowed ${
                      active ? "bg-(--button-green) text-white" : "bg-white text-black hover:bg-gray-100"
                    }`}
                  >
                    {record.syear_start}-{record.syear_end}
                  </button>
                );
              })}
            </div>
          </div>
        )}
        <div>
          <input aria-label="First Name"
            type="text"
            placeholder="First Name"
            value={formData.firstName}
            onChange={(e) =>
              setFormData({ ...formData, firstName: stripNonLetters(e.target.value) })
            }
            className={getFieldClassName("firstName")}
          />
          {renderError("firstName")}
        </div>
        <div>
          <input aria-label="Last Name"
            type="text"
            placeholder="Last Name"
            value={formData.lastName}
            onChange={(e) =>
              setFormData({ ...formData, lastName: stripNonLetters(e.target.value) })
            }
            className={getFieldClassName("lastName")}
          />
          {renderError("lastName")}
        </div>
        <div>
          <select
            value={formData.sex}
            onChange={(e) =>
              setFormData({ ...formData, sex: e.target.value as "" | "M" | "F" })
            }
            className={getFieldClassName("sex")}
          >
            <option value="">Select sex</option>
            <option value="M">Male</option>
            <option value="F">Female</option>
          </select>
          {renderError("sex")}
        </div>
        <div>
          <input aria-label="LRN Number (12 digits)"
            type="tel"
            inputMode="numeric"
            pattern="[0-9]{12}"
            minLength={12}
            maxLength={12}
            placeholder="LRN Number (12 digits)"
            value={formData.lrn}
            onChange={(e) =>
              setFormData({
                ...formData,
                lrn: e.target.value.replace(/\D/g, "").slice(0, 12),
              })
            }
            className={getFieldClassName("lrn")}
          />
          {renderError("lrn")}
        </div>
        <div>
          <select
            value={formData.gradeLevelId}
            onChange={(e) =>
              setFormData({ ...formData, gradeLevelId: e.target.value })
            }
            className={getFieldClassName("gradeLevelId")}
          >
            <option value="">Select grade level</option>
            {gradeLevels.map((gradeLevel) => (
              <option key={gradeLevel.gl_id} value={String(gradeLevel.gl_id)}>
                {gradeLevel.grade_level}
              </option>
            ))}
          </select>
          {renderError("gradeLevelId")}
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <select
              value={formData.schoolYearStart}
              onChange={(e) =>
                setFormData({
                  ...formData,
                  schoolYearStart: e.target.value,
                  schoolYearEnd: e.target.value
                    ? String(Number.parseInt(e.target.value, 10) + 1)
                    : "",
                })
              }
              className={getFieldClassName("schoolYearStart")}
            >
              <option value="">Select school year start</option>
              {startYearOptions.map((year) => (
                <option key={year} value={year}>
                  {year}
                </option>
              ))}
            </select>
            {renderError("schoolYearStart")}
          </div>
          <div>
            <select
              value={formData.schoolYearEnd}
              onChange={(e) =>
                setFormData({
                  ...formData,
                  schoolYearEnd:
                    Number.parseInt(e.target.value, 10) > parsedSchoolYearStart
                      ? e.target.value
                      : formData.schoolYearEnd,
                })
              }
              className={getFieldClassName("schoolYearEnd")} disabled
            >
              <option value="">Select school year end</option>
              {endYearOptions.map((year) => (
                <option key={year} value={year}>
                  {year}
                </option>
              ))}
            </select>
            {renderError("schoolYearEnd")}
          </div>
        </div>
        <div>
          <select
            value={formData.status}
            onChange={(e) =>
              setFormData({
                ...formData,
                status: e.target.value as "" | StudentStatus,
              })
            }
            disabled={!canEditStatus}
            className={`${getFieldClassName("status")} disabled:cursor-not-allowed disabled:bg-gray-100`}
          >
            <option value="">Select status</option>
            <option value="ENROLLED">ENROLLED</option>
            <option value="TRANSFERRED">TRANSFERRED</option>
            <option value="GRADUATED">GRADUATED</option>
            <option value="DROPPED">DROPPED</option>
            <option value="SUSPENDED">SUSPENDED</option>
          </select>
          {renderError("status")}
        </div>
        <div className="flex justify-end">
          <Button
            onClick={onSubmit}
            disabled={isSubmitting}
            className="rounded-full bg-(--button-green) px-8 py-3 text-lg text-white hover:bg-(--button-hover-green) disabled:bg-gray-400 disabled:text-white disabled:hover:bg-gray-400"
          >
            {isSubmitting ? "Saving..." : submitLabel}
          </Button>
        </div>
      </fieldset>
    </Modal>
  );
};
