import React, { useState } from 'react';
import { Modal } from '../ui/modal';
import { Button } from '../ui/button';
import { FormInputError } from '../ui/FormInputError';
import type { LibrarySubject } from '@/lib/api/types';
import { GRADE_LEVELS } from '@/lib/libraryHelpers';
import { ActionConfirmationModal } from '../general/ActionConfirmationModal';
import { wasFeedbackShown } from '@/lib/api/base';
import { useApiFeedbackStore } from '@/lib/store/apiFeedbackStore';

import { BTN_MODAL, BTN_PRIMARY, BTN_SECONDARY } from "@/components/librarian/styles";
interface AddBookModalProps {
	onClose: () => void;
	onAdd?: (book: { title: string; author: string; subject_id: number; gl_id: number }) => Promise<void> | void;
	subjects: LibrarySubject[];
}

const AddBookModal: React.FC<AddBookModalProps> = ({ onClose, onAdd, subjects }) => {
	const [bookTitle, setBookTitle] = React.useState('');
	const [authorName, setAuthorName] = React.useState('');
	const [subjectId, setSubjectId] = React.useState<number | ''>('');
	const [glId, setGlId] = React.useState<number | ''>('');
	const [isSubmitting, setIsSubmitting] = React.useState(false);
	const [errors, setErrors] = React.useState<Record<string, string>>({});
	const [showConfirm, setShowConfirm] = useState(false);

	const handleAddClick = () => {
		const newErrors: Record<string, string> = {};
		if (!bookTitle.trim()) newErrors.title = "Book title is required.";
		if (subjectId === '') newErrors.subject = "Subject is required.";
		if (glId === '') newErrors.gradeLevel = "Grade level is required.";

		if (Object.keys(newErrors).length > 0) {
			setErrors(newErrors);
			return;
		}

		setErrors({});
		setShowConfirm(true);
	};

	const handleAddConfirm = async () => {
		setShowConfirm(false);
		if (isSubmitting) return;

		setIsSubmitting(true);
		try {
			await onAdd?.({
				title: bookTitle.trim(),
				author: authorName.trim(),
				subject_id: subjectId as number,
				gl_id: glId as number,
			});
			onClose();
		} catch (error) {
			if (!wasFeedbackShown(error)) {
				useApiFeedbackStore.getState().showError(error instanceof Error ? error.message : "Failed to add book.");
			}
		} finally {
			setIsSubmitting(false);
		}
	};

	return (
		<Modal isOpen={true} onClose={onClose} title="Add Book" isLoading={isSubmitting}>
			<div className="space-y-4">
				<div>
					<input
						type="text"
						value={bookTitle}
						onChange={(event) => setBookTitle(event.target.value)}
						disabled={isSubmitting}
						placeholder="Name of Book"
						className={`w-full px-4 py-3 text-lg border-2 rounded-md focus:outline-none focus:ring-2 transition-all placeholder-gray-400 ${
							errors.title ? "border-red-500 focus:ring-red-500/50 shadow-[0_0_10px_rgba(239,68,68,0.1)]" : "border-black focus:ring-(--button-green)"
						}`}
					/>
					<FormInputError message={errors.title} />
				</div>
				<input
					type="text"
					value={authorName}
					onChange={(event) => setAuthorName(event.target.value)}
					disabled={isSubmitting}
					placeholder="Name of Author (Optional)"
					className="w-full px-4 py-3 text-lg border-2 border-black rounded-md focus:outline-none focus:ring-2 focus:ring-(--button-green) transition-all placeholder-gray-400"
				/>
				<div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
					<div>
						<select
							value={subjectId}
							onChange={(event) => setSubjectId(Number(event.target.value))}
							disabled={isSubmitting}
							className={`w-full bg-white px-4 py-3 text-lg border-2 rounded-md focus:outline-none focus:ring-2 transition-colors cursor-pointer hover:border-gray-600 disabled:cursor-not-allowed disabled:opacity-60 ${
								errors.subject ? "border-red-500 focus:ring-red-500/50 shadow-[0_0_10px_rgba(239,68,68,0.1)]" : "border-black focus:ring-(--button-green)"
							}`}
						>
							<option value="" disabled>SUBJECT</option>
							{subjects.map((subject) => (
								<option key={subject.subject_id} value={subject.subject_id}>
									{subject.name}
								</option>
							))}
						</select>
						<FormInputError message={errors.subject} />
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
								<option key={g.id} value={g.id}>{g.label}</option>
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
						onClick={handleAddClick}
						disabled={isSubmitting}
						className={`${BTN_PRIMARY} ${BTN_MODAL}`}
					>
						{isSubmitting ? "Adding..." : "Add"}
					</Button>
				</div>
			</div>

			<ActionConfirmationModal
				isOpen={showConfirm}
				onClose={() => setShowConfirm(false)}
				onConfirm={() => void handleAddConfirm()}
				title="Confirm Add Book"
				message={`Are you sure you want to add "${bookTitle}" to the library?`}
				confirmLabel="Add Book"
				isLoading={isSubmitting}
			/>
		</Modal>
	);
};

export default AddBookModal;

