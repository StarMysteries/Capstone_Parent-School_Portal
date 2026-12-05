import React from 'react';
import { Modal } from '../ui/modal';
import { Button } from '../ui/button';
import { useApiFeedbackStore } from "@/lib/store/apiFeedbackStore";
import { MAX_COPIES_PER_TITLE } from "@/lib/libraryHelpers";

import { BTN_MODAL, BTN_PRIMARY, BTN_SECONDARY } from "@/components/librarian/styles";
interface AddNumberOfCopiesModalProps {
	onClose: () => void;
	onAdd?: (numberOfCopies: number) => void;
	remaining: number;
}

const AddNumberOfCopiesModal: React.FC<AddNumberOfCopiesModalProps> = ({ onClose, onAdd, remaining }) => {
	const [numberOfCopies, setNumberOfCopies] = React.useState<string>('');
	const { showError, clearFeedback } = useApiFeedbackStore();

	const handleAdd = () => {
		clearFeedback();
		const parsedNumber = Number(numberOfCopies);
		if (parsedNumber > remaining) {
			showError(`Only ${remaining} more can be added (maximum ${MAX_COPIES_PER_TITLE} copies per title).`);
		} else if (Number.isInteger(parsedNumber) && parsedNumber > 0) {
			onAdd?.(parsedNumber);
			onClose();
		} else {
			showError("Please enter a valid number of copies.");
		}
	};

	return (
		<Modal isOpen={true} onClose={onClose} title="Add Copies">
			<div className="space-y-4">
				<input
					type="number"
					min={1}
					max={remaining}
					aria-label="Number of copies"
					value={numberOfCopies}
					onChange={(event) => setNumberOfCopies(event.target.value)}
					placeholder="Input Number of Copies"
					className="w-full px-4 py-3 text-lg border-2 border-black rounded-md focus:outline-none focus:ring-2 focus:ring-(--button-green) transition-colors hover:border-gray-600 disabled:cursor-not-allowed disabled:opacity-60 placeholder-gray-400"
				/>
				<p className="text-sm text-gray-700">Up to {remaining} can be added. Maximum limit: {MAX_COPIES_PER_TITLE} copies.</p>
				<div className="flex justify-end gap-3">
					<Button
						type="button"
						onClick={onClose}
						className={`${BTN_SECONDARY} ${BTN_MODAL}`}
					>
						Cancel
					</Button>
					<Button
						type="button"
						onClick={handleAdd}
						className={`${BTN_PRIMARY} ${BTN_MODAL}`}
					>
						Add
					</Button>
				</div>
			</div>
		</Modal>
	);
};

export default AddNumberOfCopiesModal;
