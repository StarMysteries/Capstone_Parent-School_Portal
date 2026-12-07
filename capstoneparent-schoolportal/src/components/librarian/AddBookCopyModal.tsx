import React from 'react';
import { Plus } from 'lucide-react';
import AddNumberOfCopiesModal from './AddNumberOfCopiesModal';
import { Modal } from '../ui/modal';
import { Button } from '../ui/button';
import { useApiFeedbackStore } from "@/lib/store/apiFeedbackStore";
import { MAX_COPIES_PER_TITLE } from "@/lib/libraryHelpers";
import { wasFeedbackShown } from "@/lib/api/base";

import { BTN_MODAL, BTN_PRIMARY, BTN_SECONDARY } from "@/components/librarian/styles";
interface AddBookCopyModalProps {
	onClose: () => void;
	bookTitle?: string;
	itemLabel?: string;
	onAddCopies: (quantity: number) => Promise<void>;
	remaining: number;
}

const AddBookCopyModal: React.FC<AddBookCopyModalProps> = ({
	onClose,
	bookTitle = 'Book',
	itemLabel = 'Book',
	onAddCopies,
	remaining,
}) => {
	const [quantity, setQuantity] = React.useState(0);
	const [isAddNumberModalOpen, setIsAddNumberModalOpen] = React.useState(false);
	const [isSaving, setIsSaving] = React.useState(false);
	const { showError, clearFeedback } = useApiFeedbackStore();

	const copyLabel = (count: number) => `${count} ${count === 1 ? 'copy' : 'copies'}`;

	const handleSave = async () => {
		if (quantity === 0) {
			onClose();
			return;
		}

		clearFeedback();
		setIsSaving(true);
		try {
			await onAddCopies(quantity);
			onClose();
		} catch (error) {
			console.error("Failed to add copies", error);
			if (!wasFeedbackShown(error)) {
				showError(error instanceof Error ? error.message : "Failed to add copies.");
			}
		} finally {
			setIsSaving(false);
		}
	};

	return (
		<>
			<Modal isOpen={true} onClose={onClose} title={`Add ${itemLabel} Copies`} isLoading={isSaving}>
				<div className="space-y-4">
					<div className="flex flex-wrap items-center justify-between gap-3">
						<div className="rounded-md bg-gray-100 px-4 py-2 text-sm font-semibold text-gray-700">
						Copying: {bookTitle}
						</div>
						<Button
							type="button"
							onClick={() => setIsAddNumberModalOpen(true)}
							disabled={isSaving || quantity >= remaining}
							className={BTN_PRIMARY}
						>
							<Plus className="h-4 w-4" />
							Add Copy
						</Button>
					</div>

					<p className={`text-sm font-semibold ${quantity >= remaining ? "text-red-600" : "text-gray-700"}`}>
						{remaining === 0
							? `This title already has the maximum of ${MAX_COPIES_PER_TITLE} copies.`
							: `${copyLabel(remaining - quantity)} can still be added.`}
					</p>
					<p className="text-sm font-semibold text-gray-700">
						Maximum limit: {MAX_COPIES_PER_TITLE} copies
					</p>

					<div className="flex items-center justify-between gap-3 rounded-md border border-gray-200 bg-gray-50 px-4 py-4">
						<span className="text-sm text-gray-700">
							{quantity === 0
								? "No new copies staged. Click 'Add Copy' to begin."
								: `${copyLabel(quantity)} will be added. Copy numbers are assigned automatically when you save.`}
						</span>
						{quantity > 0 && (
							<button
								type="button"
								onClick={() => setQuantity(0)}
								disabled={isSaving}
								className="cursor-pointer text-sm font-semibold text-red-600 transition-colors hover:text-red-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500 disabled:cursor-not-allowed disabled:opacity-50"
							>
								Clear
							</button>
						)}
					</div>
					<div className="flex justify-end gap-3">
						<Button
							type="button"
							onClick={onClose}
							disabled={isSaving}
							className={`${BTN_SECONDARY} ${BTN_MODAL}`}
						>
							Cancel
						</Button>
						<Button
							type="button"
							onClick={handleSave}
							disabled={isSaving || quantity === 0}
							className={`${BTN_PRIMARY} ${BTN_MODAL}`}
						>
							{isSaving ? `Saving ${copyLabel(quantity)}...` : `Save ${itemLabel} Copies`}
						</Button>
					</div>
				</div>
			</Modal>

			{isAddNumberModalOpen && (
				<AddNumberOfCopiesModal
					onClose={() => setIsAddNumberModalOpen(false)}
					remaining={remaining - quantity}
					onAdd={(count) => setQuantity((current) => current + count)}
				/>
			)}
		</>
	);
};

export default AddBookCopyModal;
