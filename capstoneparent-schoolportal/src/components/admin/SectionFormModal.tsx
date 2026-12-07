import React from "react";
import { Button } from "../ui/button";
import { Modal } from "../ui/modal";
import { FormInputError } from "../ui/FormInputError";

interface SectionFormData {
  name: string;
  gl_id: string;
}

interface GradeLevelChoice {
  gl_id: number;
  grade_level: string;
}

interface SectionFormModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSubmit: () => void;
  title: string;
  submitLabel: string;
  formData: SectionFormData;
  setFormData: React.Dispatch<React.SetStateAction<SectionFormData>>;
  isLoading?: boolean;
  errors?: Partial<Record<keyof SectionFormData, string>>;
  gradeLevels: GradeLevelChoice[];
  loadingLabel: string;
}

export const SectionFormModal = ({
  isOpen,
  onClose,
  onSubmit,
  title,
  submitLabel,
  formData,
  setFormData,
  isLoading = false,
  errors = {},
  gradeLevels,
  loadingLabel,
}: SectionFormModalProps) => {
  const getFieldClassName = (fieldName: keyof SectionFormData) => {
    const errorState = errors[fieldName]
      ? "border-red-500 focus:ring-red-500/50 shadow-[0_0_10px_rgba(239,68,68,0.1)]"
      : "border-black focus:ring-(--button-green)";
    return `w-full px-4 py-3 text-lg border-2 rounded-md focus:outline-none focus:ring-2 placeholder-gray-400 transition-all ${errorState}`;
  };

  const renderError = (fieldName: keyof SectionFormData) => (
    <FormInputError message={errors[fieldName]} />
  );

  return (
    <Modal isOpen={isOpen} onClose={onClose} isLoading={isLoading} title={title}>
      <div className="space-y-4">
        <div>
          <select
            value={formData.gl_id}
            onChange={(e) => setFormData({ ...formData, gl_id: e.target.value })}
            className={getFieldClassName("gl_id")}
            aria-label="Grade level"
            disabled={isLoading}
          >
            <option value="">Select grade level</option>
            {gradeLevels.map((grade) => (
              <option key={grade.gl_id} value={String(grade.gl_id)}>
                {grade.grade_level}
              </option>
            ))}
          </select>
          {renderError("gl_id")}
        </div>
        <div>
          <input aria-label="Section name"
            type="text"
            maxLength={50}
            disabled={isLoading}
            placeholder="Section name"
            value={formData.name}
            onChange={(e) => setFormData({ ...formData, name: e.target.value.toUpperCase() })}
            className={getFieldClassName("name")}
          />
          {renderError("name")}
        </div>
        <div className="flex justify-end">
          <Button
            type="button"
            onClick={onSubmit}
            disabled={isLoading}
            className="bg-(--button-green) hover:bg-(--button-hover-green) text-white px-8 py-3 text-lg rounded-full disabled:bg-gray-400 disabled:text-white disabled:hover:bg-gray-400 flex items-center gap-2"
          >
            {isLoading ? loadingLabel : submitLabel}
          </Button>
        </div>
      </div>
    </Modal>
  );
};
