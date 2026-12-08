import { X } from "lucide-react";
import { useEffect, useId } from "react";
import { cn } from "@/lib/utils";

let openModalCount = 0;
let bodyOverflowBeforeLock = "";

interface ModalProps {
	isOpen: boolean;
	onClose: () => void;
	title: string;
	children: React.ReactNode;
	contentClassName?: string;
	/** Extra classes for the body wrapper (the area below the title). */
	bodyClassName?: string;
	/** While true (async action running) backdrop click, Escape and the X button do not close the modal. */
	isLoading?: boolean;
}

export const Modal = ({ isOpen, onClose, title, children, contentClassName, bodyClassName, isLoading = false }: ModalProps) => {
	const titleId = useId();

	useEffect(() => {
		if (!isOpen) return;
		// Ref-counted so overlapping modals (one closing while another opens) never leave the page locked.
		if (openModalCount++ === 0) bodyOverflowBeforeLock = document.body.style.overflow;
		document.body.style.overflow = "hidden";
		const handleKeyDown = (event: KeyboardEvent) => {
			if (event.key === "Escape" && !isLoading) onClose();
		};
		document.addEventListener("keydown", handleKeyDown);
		return () => {
			if (--openModalCount === 0) document.body.style.overflow = bodyOverflowBeforeLock;
			document.removeEventListener("keydown", handleKeyDown);
		};
	}, [isOpen, onClose, isLoading]);

	if (!isOpen) return null;

	return (
		<div
			className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto p-4 animate-in fade-in duration-200"
			onClick={isLoading ? undefined : onClose}
		>
			{/* Backdrop with opacity */}
			<div className="absolute inset-0 bg-black/50 backdrop-blur-sm" />

			{/* Modal Content */}
			<div
				role="dialog"
				aria-modal="true"
				aria-labelledby={title ? titleId : undefined}
				className={cn(
					"relative w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-lg bg-yellow-100 shadow-2xl animate-in zoom-in-95 duration-200",
					contentClassName
				)}
				onClick={(e) => e.stopPropagation()}
			>
				{title && (
					<div className="flex justify-between items-start p-6 pb-3">
						<h2 id={titleId} className="text-3xl font-bold text-black">{title}</h2>
						<button
							type="button"
							onClick={onClose}
							disabled={isLoading}
							className="text-red-600 hover:text-red-800 transition-colors text-3xl font-bold leading-none disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:text-red-600"
							aria-label="Close modal"
						>
							<X className="h-8 w-8" strokeWidth={3} />
						</button>
					</div>
				)}

				<div className={cn(title ? "px-6 pb-6" : "", bodyClassName)}>{children}</div>
			</div>
		</div>
	);
};
