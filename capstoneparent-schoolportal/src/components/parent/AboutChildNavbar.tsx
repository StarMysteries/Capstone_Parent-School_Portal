import { useState } from "react";
import { Link } from "react-router-dom";

type AboutChildTab = "class-schedule" | "quarterly-grades" | "library-records";

interface AboutChildNavbarProps {
	activeTab?: AboutChildTab;
	onTabChange?: (tab: AboutChildTab) => void;
}

const tabs: { key: AboutChildTab; label: string; path?: string }[] = [
	{ key: "class-schedule", label: "Class Schedule", path: "/classschedule" },
	{ key: "quarterly-grades", label: "Quarterly Grades", path: "/quarterlygrades" },
	{ key: "library-records", label: "Library Records", path: "/libraryrecords" },
];

export const AboutChildNavbar = ({
	activeTab: controlledActiveTab,
	onTabChange,
}: AboutChildNavbarProps) => {
	const [internalActiveTab, setInternalActiveTab] =
		useState<AboutChildTab>("class-schedule");

	const activeTab = controlledActiveTab ?? internalActiveTab;

	const handleTabClick = (tab: AboutChildTab) => {
		if (!controlledActiveTab) {
			setInternalActiveTab(tab);
		}
		onTabChange?.(tab);
	};

	return (
		<div className="w-full bg-white px-3 py-3 md:px-10 md:py-6">
			<nav aria-label="About your child" className="mx-auto grid max-w-6xl grid-cols-3 gap-1.5 sm:gap-2 md:flex md:items-center md:justify-between md:gap-12">
				{tabs.map((tab) => {
					const isActive = tab.key === activeTab;
					const tabClassName = `flex min-h-12 items-center justify-center break-words rounded-xl px-1.5 py-2 text-center text-sm leading-tight sm:rounded-2xl sm:px-4 sm:text-xl md:block md:min-h-11 md:px-6 md:py-3 md:text-3xl font-medium transition-colors ${
						isActive ? "font-semibold" : "hover:opacity-80"
					}`;
					const tabStyle = {
						backgroundColor: isActive ? "var(--button-green)" : "transparent",
						color: isActive ? "var(--button-white)" : "#111827",
					};

					if (tab.path) {
						return (
							<Link
								key={tab.key}
								to={tab.path}
								onClick={() => handleTabClick(tab.key)}
								className={tabClassName}
								style={tabStyle}
							>
								{tab.label}
							</Link>
						);
					}

					return (
						<button
							key={tab.key}
							type="button"
							onClick={() => handleTabClick(tab.key)}
							className={tabClassName}
							style={tabStyle}
						>
							{tab.label}
						</button>
					);
				})}
			</nav>
		</div>
	);
};
