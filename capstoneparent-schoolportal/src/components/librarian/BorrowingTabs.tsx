import { NavLink } from "react-router-dom";
import { PageHeader } from "./PageHeader";

const TABS = [
  { to: "/borrowresources", label: "Borrow a Resource" },
  { to: "/borrowedresources", label: "Returns" },
];

export const BorrowingTabs = ({ title, description }: { title: string; description: string }) => (
  <div className="mb-6">
    <PageHeader title={title} description={description} />
    <nav aria-label="Borrowing and Return" className="flex flex-wrap gap-2 border-b border-gray-200">
      {TABS.map((tab) => (
        <NavLink
          key={tab.to}
          to={tab.to}
          className={({ isActive }) =>
            `border-b-2 px-4 py-2 font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-(--button-green) ${
              isActive
                ? "border-(--button-green) text-gray-900"
                : "border-transparent text-gray-500 hover:bg-gray-50 hover:text-gray-900"
            }`
          }
        >
          {tab.label}
        </NavLink>
      ))}
    </nav>
  </div>
);
