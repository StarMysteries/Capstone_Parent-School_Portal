export const RecordsDropdown = () => {
  return (
    <div className="absolute mt-2 w-48 bg-(--navbar-bg) border border-gray-200 rounded-md shadow-lg z-10">
      <a
        href="/managebooks"
        className="block px-4 py-2 text-gray-800 transition-colors hover:bg-gray-100 focus-visible:bg-gray-100 focus-visible:outline-none"
      >
        Manage Books
      </a>
      <a
        href="/managelearningresources"
        className="block px-4 py-2 text-gray-800 transition-colors hover:bg-gray-100 focus-visible:bg-gray-100 focus-visible:outline-none"
      >
        Manage Learning Materials
      </a>
      <a
        href="/borrowedresources"
        className="block px-4 py-2 text-gray-800 transition-colors hover:bg-gray-100 focus-visible:bg-gray-100 focus-visible:outline-none"
      >
        Borrowed Resources
        </a>
      <a
        href="/managecategories"
        className="block px-4 py-2 text-gray-800 transition-colors hover:bg-gray-100 focus-visible:bg-gray-100 focus-visible:outline-none"
      >
        Manage Categories
      </a>
    </div>
  );
};