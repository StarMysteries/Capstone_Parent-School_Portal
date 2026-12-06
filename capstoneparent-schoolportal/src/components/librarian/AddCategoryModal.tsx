import React, { useState } from "react";
import { Modal } from "../ui/modal";
import { Button } from "../ui/button";
import { ActionConfirmationModal } from "../general/ActionConfirmationModal";

import { BTN_MODAL, BTN_PRIMARY, BTN_SECONDARY } from "@/components/librarian/styles";
interface AddCategoryModalProps {
	onClose: () => void;
	onAdd?: (categoryName: string) => Promise<void> | void;
}

const AddCategoryModal: React.FC<AddCategoryModalProps> = ({ onClose, onAdd }) => {
	const [categoryName, setCategoryName] = React.useState("");
	const [isSubmitting, setIsSubmitting] = React.useState(false);
	const [showConfirm, setShowConfirm] = useState(false);

	const handleAddClick = () => {
		const trimmedCategoryName = categoryName.trim();
		if (!trimmedCategoryName) {
			return;
		}
		setShowConfirm(true);
	};

	const handleAddConfirm = async () => {
		setShowConfirm(false);
		const trimmedCategoryName = categoryName.trim();
		if (!trimmedCategoryName || isSubmitting) {
			return;
		}

		setIsSubmitting(true);
		try {
			await onAdd?.(trimmedCategoryName);
			onClose();
		} finally {
			setIsSubmitting(false);
		}
	};

	return (
		<Modal isOpen={true} onClose={onClose} title="Add Category" isLoading={isSubmitting}>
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
				title="Confirm Add Category"
				message={`Are you sure you want to add "${categoryName}" as a new category?`}
				confirmLabel="Add Category"
				isLoading={isSubmitting}
			/>
		</Modal>
	);
};

export default AddCategoryModal;
