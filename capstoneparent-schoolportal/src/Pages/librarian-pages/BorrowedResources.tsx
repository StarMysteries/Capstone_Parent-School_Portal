import { NavbarLibrarian } from "@/components/librarian/NavbarLibrarian";
import BorrowedCopyModal from "@/components/librarian/BorrowedCopyModal";
import { BorrowingTabs } from "@/components/librarian/BorrowingTabs";

export const BorrowedResources = () => {
  return (
    <div className="min-h-screen">
      <NavbarLibrarian />
      <main className="mx-auto max-w-[1280px] px-4 py-12">
        <div className="rounded-lg bg-white p-4 shadow-md sm:p-8">
          <BorrowingTabs />
          <BorrowedCopyModal />
        </div>
      </main>
    </div>
  );
};
