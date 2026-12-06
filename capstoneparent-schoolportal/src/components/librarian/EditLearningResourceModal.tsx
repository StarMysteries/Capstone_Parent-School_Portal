import React, { useState } from 'react';
import { Modal } from '../ui/modal';
import { Button } from '../ui/button';
import { FormInputError } from '../ui/FormInputError';
import type { LibraryCategory } from '@/lib/api/types';
import { GRADE_LEVELS } from '@/lib/libraryHelpers';
import { ActionConfirmationModal } from '../general/ActionConfirmationModal';

import { BTN_MODAL, BTN_PRIMARY, BTN_SECONDARY } from "@/components/librarian/styles";
interface EditLearningResourceModalProps {
	onClose: () => void;
	onSave?: (resource: { title: string; category_id: number; gl_id: number }) => Promise<void> | void;
	categories: LibraryCategory[];
	initialResource?: {
		title?: string;
		category_id?: number;
		gl_id?: number;
	};
}

const EditLearningResourceModal: React.FC<EditLearningResourceModalProps> = ({
	onClose,
	onSave,
	initialResource,
	categories,
}) => {
	const [resourceTitle, setResourceTitle] = React.useState(initialResource?.title ?? '');
	const [categoryId, setCategoryId] = React.useState<number | ''>(initialResource?.category_id ?? '');
	const [glId, setGlId] = React.useState<number | ''>(initialResource?.gl_id ?? '');
	const [isSubmitting, setIsSubmitting] = React.useState(false);
	const [errors, setErrors] = React.useState<Record<string, string>>({});
	const [showConfirm, setShowConfirm] = useState(false);

	const handleSaveClick = () => {
		const newErrors: Record<string, string> = {};
		if (!resourceTitle.trim()) newErrors.title = "Resource title is required.";
		if (categoryId === '') newErrors.category = "Category is required.";
		if (glId === '') newErrors.gradeLevel = "Grade level is required.";

		if (Object.keys(newErrors).length > 0) {
			setErrors(newErrors);
			return;
		}

		setErrors({});
		setShowConfirm(true);
	};

	const handleSaveConfirm = async () => {
		setShowConfirm(false);
		if (isSubmitting) return;

		setIsSubmitting(true);
		try {
			await onSave?.({
				title: resourceTitle.trim(),
				category_id: categoryId as number,
				gl_id: glId as number,
			});
			onClose();
		} finally {
			setIsSubmitting(false);
		}
	};

	return (
		<Modal isOpen={true} onClose={onClose} title="Edit Learning Resource" isLoading={isSubmitting}>
			<div className="space-y-4">
				<div>
					<input
						type="text"
						value={resourceTitle}
						onChange={(event) => setResourceTitle(event.target.value)}
						disabled={isSubmitting}
						placeholder="Name of Learning Resource"
						className={`w-full px-4 py-3 text-lg border-2 rounded-md focus:outline-none focus:ring-2 transition-all placeholder-gray-400 ${
							errors.title ? "border-red-500 focus:ring-red-500/50 shadow-[0_0_10px_rgba(239,68,68,0.1)]" : "border-black focus:ring-(--button-green)"
						}`}
					/>
					<FormInputError message={errors.title} />
				</div>
				<div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
					<div>
						<select
							value={categoryId}
							onChange={(event) => setCategoryId(Number(event.target.value))}
							disabled={isSubmitting}
							className={`w-full bg-white px-4 py-3 text-lg border-2 rounded-md focus:outline-none focus:ring-2 transition-colors cursor-pointer hover:border-gray-600 disabled:cursor-not-allowed disabled:opacity-60 ${
								errors.category ? "border-red-500 focus:ring-red-500/50 shadow-[0_0_10px_rgba(239,68,68,0.1)]" : "border-black focus:ring-(--button-green)"
							}`}
						>
							<option value="" disabled>CATEGORY</option>
							{categories.map((cat) => (
								<option key={cat.category_id} value={cat.category_id}>
									{cat.category_name}
									{cat.status === "INACTIVE" ? " (Inactive)" : ""}
								</option>
							))}
						</select>
						<FormInputError message={errors.category} />
					</div>
					<div>
						<select
							value={glId}
							onChange={(event) => setGlId(Number(event.target.value))}
							disabled={isSubmitting}
							className={`w-full bg-white px-4 py-3 text-lg border-2 rounded-md focus:outline-none focus:ring-2 transition-colors cursor-pointer hover:border-gray-600 disabled:cursor-not-allowed disabled:opacity-60 ${
								errors.gradeLevel ? "border-red-500 focus:ring-red-500/50 shadow-[0_0_10px_rgba(239,68,68,0.1)]" : "border-black focus:ring-(--button-green)"
							}`}
						>
							<option value="" disabled>GRADE LEVEL</option>
							{GRADE_LEVELS.map((g) => (
								<option key={g.id} value={g.id}>
									{g.label}
								</option>
							))}
						</select>
						<FormInputError message={errors.gradeLevel} />
					</div>
				</div>
				<div className="flex justify-end gap-3">
					<Button
						type="button"
						onClick={onClose}
						disabled={isSubmitting}
						className={`${BTN_SECONDARY} ${BTN_MODAL}`}
					>
						Cancel
					</Button>
					<Button
						type="button"
						onClick={handleSaveClick}
						disabled={isSubmitting}
						className={`${BTN_PRIMARY} ${BTN_MODAL}`}
					>
						{isSubmitting ? "Saving..." : "Save"}
					</Button>
				</div>
			</div>

			<ActionConfirmationModal
				isOpen={showConfirm}
				onClose={() => setShowConfirm(false)}
				onConfirm={() => void handleSaveConfirm()}
				title="Confirm Save Changes"
				message="Are you sure you want to save the changes to this learning resource?"
				confirmLabel="Save Changes"
				isLoading={isSubmitting}
			/>
		</Modal>
	);
};

export default EditLearningResourceModal;
