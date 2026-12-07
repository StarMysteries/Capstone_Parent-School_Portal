import React from "react";
import { Modal } from "../ui/modal";
import { Button } from "../ui/button";
import { ActionConfirmationModal } from "../general/ActionConfirmationModal";

import { BTN_MODAL, BTN_PRIMARY, BTN_SECONDARY } from "@/components/librarian/styles";
interface EditCategoryModalProps {
	onClose: () => void;
	onEdit?: (categoryName: string) => Promise<void> | void;
	initialCategoryName?: string;
}

const EditCategoryModal: React.FC<EditCategoryModalProps> = ({
	onClose,
	onEdit,
	initialCategoryName = "",
}) => {
	const [categoryName, setCategoryName] = React.useState(initialCategoryName);
	const [isSubmitting, setIsSubmitting] = React.useState(false);
	const [showConfirm, setShowConfirm] = React.useState(false);

	const handleEditClick = () => {
		const trimmedCategoryName = categoryName.trim();
		if (!trimmedCategoryName) {
			return;
		}
		setShowConfirm(true);
	};

	const handleEditConfirm = async () => {
		setShowConfirm(false);
		const trimmedCategoryName = categoryName.trim();
		if (!trimmedCategoryName || isSubmitting) {
			return;
		}

		setIsSubmitting(true);
		try {
			await onEdit?.(trimmedCategoryName);
			onClose();
		} finally {
			setIsSubmitting(false);
		}
	};

	return (
		<Modal isOpen={true} onClose={onClose} title="Edit Category" isLoading={isSubmitting}>
			<div className="space-y-4">
				<input
					type="text"
					value={categoryName}
					onChange={(event) => setCategoryName(event.target.value)}
					disabled={isSubmitting}
					placeholder="Category name"
					className="w-full px-4 py-3 text-lg border-2 border-black rounded-md focus:outline-none focus:ring-2 focus:ring-(--button-green) transition-colors hover:border-gray-600 disabled:cursor-not-allowed disabled:opacity-60 placeholder-gray-400"
				/>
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
						onClick={handleEditClick}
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
				onConfirm={() => void handleEditConfirm()}
				title="Confirm Save Changes"
				message="Are you sure you want to save changes to this category?"
				confirmLabel="Save Changes"
				isLoading={isSubmitting}
			/>
		</Modal>
	);
};

export default EditCategoryModal;
