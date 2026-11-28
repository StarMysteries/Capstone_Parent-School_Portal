export const RecordsDropdown = () => {
  return (
    <div className="absolute mt-2 w-48 bg-(--navbar-bg) border border-gray-200 rounded-md shadow-lg z-10">
      <a
        href="/manageparentverification"
        className="block px-4 py-2 text-gray-800 hover:bg-gray-100"
      >
        Manage Parent Verification
      </a>
      <a
        href="/managesections"
        className="block px-4 py-2 text-gray-800 hover:bg-gray-100"
      >
        Manage Sections
      </a>
      <a
        href="/managestaffaccounts"
        className="block px-4 py-2 text-gray-800 hover:bg-gray-100"
      >
        Manage Employee Accounts
      </a>
      <a
        href="/managestudents"
        className="block px-4 py-2 text-gray-800 hover:bg-gray-100"
      >
        Manage Students
      </a>
    </div>
  );
};