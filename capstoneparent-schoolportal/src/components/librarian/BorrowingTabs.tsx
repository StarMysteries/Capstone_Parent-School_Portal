import { NavLink } from "react-router-dom";

const TABS = [
  { to: "/borrowedresources", label: "Borrow Records" },
  { to: "/borrowresources", label: "Borrow a Resource" },
];

export const BorrowingTabs = () => (
  <div className="mb-6">
    <h1 className="mb-3 text-3xl font-bold">Borrowing</h1>
    <nav aria-label="Borrowing" className="flex flex-wrap gap-2 border-b border-gray-200">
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
