import { PageHeader } from "@/components/librarian/PageHeader";
import { NavbarLibrarian } from "@/components/librarian/NavbarLibrarian";
import AddBookModal from "@/components/librarian/AddBookModal";
import EditBookModal from "@/components/librarian/EditBookModal";
import BookCopyModal from "@/components/librarian/BookCopyModal";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Search, Pencil } from "lucide-react";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { libraryApi } from "@/lib/api/libraryApi";
import { invalidateLibrary, libraryKeys } from "@/lib/queryKeys.library";
import { REFERENCE_STALE_MS } from "@/lib/queryClient";
import { useQueryErrorFeedback } from "@/lib/useQueryErrorFeedback";
import { Pager } from "@/components/librarian/CopyPager";
import { useFilterPage } from "@/hooks/useFilterPage";
import type { LearningMaterial } from "@/lib/api/types";
import { defaultBookCategoryId, formatGradeLevel, GRADE_LEVELS, getBadgeColorsForString, paginate } from "@/lib/libraryHelpers";
import { Loader } from "@/components/ui/Loader";

import { BTN_DANGER, BTN_PAGE, BTN_PRIMARY, ICON_BTN, INPUT_CLS, LIST_ROW, SELECT_TRIGGER } from "@/components/librarian/styles";
const EMPTY_MATERIALS: LearningMaterial[] = [];

export const ManageBooks = () => {
  const [searchQuery, setSearchQuery] = useState("");
  const [subjectFilter, setSubjectFilter] = useState<string>("all");
  const [gradeFilter, setGradeFilter] = useState<string>("all");
  const [isAddBookModalOpen, setIsAddBookModalOpen] = useState(false);
  const [isEditBookModalOpen, setIsEditBookModalOpen] = useState(false);
  const [isBookCopyModalOpen, setIsBookCopyModalOpen] = useState(false);
  const [selectedBookId, setSelectedBookId] = useState<number | null>(null);

  const queryClient = useQueryClient();
  const booksQuery = useQuery({
    queryKey: libraryKeys.materials("Book"),
    queryFn: () => libraryApi.getEveryMaterial("Book"),
  });
  const subjectsQuery = useQuery({
    queryKey: libraryKeys.subjects(),
    queryFn: () => libraryApi.getAllSubjects(),
    staleTime: REFERENCE_STALE_MS,
  });
  const categoriesQuery = useQuery({
    queryKey: libraryKeys.categories(),
    queryFn: () => libraryApi.getAllCategories(),
    staleTime: REFERENCE_STALE_MS,
  });
  useQueryErrorFeedback(
    booksQuery.error ?? subjectsQuery.error ?? categoriesQuery.error,
    "Failed to load books",
  );
  const books = booksQuery.data ?? EMPTY_MATERIALS;
  const subjects = subjectsQuery.data?.data ?? [];
  const categories = categoriesQuery.data?.data ?? [];
  const loading = booksQuery.isLoading || subjectsQuery.isLoading || categoriesQuery.isLoading;

  const filteredBooks = books.filter((book) => {
    const matchesSearch = book.item_name.toLowerCase().includes(searchQuery.toLowerCase());
    const matchesSubject =
      subjectFilter === "all" || book.subject_id?.toString() === subjectFilter;
    const matchesGrade =
      gradeFilter === "all" || book.gl_id.toString() === gradeFilter;
    return matchesSearch && matchesSubject && matchesGrade;
  });
  const [page, setPage] = useFilterPage(`${searchQuery}|${subjectFilter}|${gradeFilter}`);
  const paged = paginate(filteredBooks, page);
  const hasActiveFilters =
    searchQuery.trim() !== "" || subjectFilter !== "all" || gradeFilter !== "all";

  const handleAddBooks = async (newBook: {
    title: string;
    author: string;
    subject_id: number;
    gl_id: number;
  }) => {
    const categoryId = defaultBookCategoryId(categories);

    if (!categoryId) {
      throw new Error("Create an active category in Maintenance before adding books.");
    }

    await libraryApi.createMaterial({
      item_name: newBook.title,
      author: newBook.author,
      item_type: "Book",
      category_id: categoryId,
      subject_id: newBook.subject_id,
      gl_id: newBook.gl_id,
    });
    await invalidateLibrary(queryClient);
  };

  const selectedBook = books.find((book) => book.item_id === selectedBookId);

  const handleOpenEditBookModal = (bookId: number) => {
    setSelectedBookId(bookId);
    setIsEditBookModalOpen(true);
  };

  const handleCloseEditBookModal = () => {
    setIsEditBookModalOpen(false);
    setSelectedBookId(null);
  };

  const handleSaveEditedBook = async (updatedBook: {
    title: string;
    author: string;
    subject_id: number;
    gl_id: number;
  }) => {
    if (!selectedBookId) return;
    await libraryApi.updateMaterial(selectedBookId, {
      item_name: updatedBook.title,
      author: updatedBook.author,
      subject_id: updatedBook.subject_id,
      gl_id: updatedBook.gl_id,
    });
    await invalidateLibrary(queryClient);
  };

  const handleMaterialUpdated = async (updatedMaterial: LearningMaterial) => {
    queryClient.setQueryData<LearningMaterial[]>(libraryKeys.materials("Book"), (current) =>
      current?.map((book) =>
        book.item_id === updatedMaterial.item_id ? updatedMaterial : book,
      ),
    );
  };

  return (
    <>
      <div className="min-h-screen">
        <NavbarLibrarian />
        <main className="mx-auto max-w-6xl px-4 py-12">
          <div className="rounded-lg bg-white p-8 shadow-md">
            <PageHeader
              title="Manage Books"
              description="Add, edit, and track books and their copies in the library."
            />
            <div className="mb-6 flex flex-col gap-4 md:flex-row md:items-center md:justify-end">
              <Button
                className={`${BTN_PRIMARY} ${BTN_PAGE}`}
                onClick={() => setIsAddBookModalOpen(true)}
              >
                Add Book
              </Button>
            </div>

            <section className="mb-6 flex flex-col gap-4 md:flex-row md:items-center">
              <div className="relative flex-1">
                <Search className="absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-gray-400" />
                <Input aria-label="Search book"
                  placeholder="Search book..."
                  value={searchQuery}
                  onChange={(event) => setSearchQuery(event.target.value)}
                  className={`${INPUT_CLS} py-2 pl-10 pr-4`}
                />
              </div>

              <div className="flex gap-2">
                <Select value={subjectFilter} onValueChange={setSubjectFilter}>
                  <SelectTrigger className={SELECT_TRIGGER}>
                    <SelectValue placeholder="Subject" />
                  </SelectTrigger>
                  <SelectContent className="bg-white">
                    <SelectItem value="all">All</SelectItem>
                    {subjects.map((subject) => (
                      <SelectItem
                        key={subject.subject_id}
                        value={subject.subject_id.toString()}
                      >
                        {subject.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>

                <Select value={gradeFilter} onValueChange={setGradeFilter}>
                  <SelectTrigger className={SELECT_TRIGGER}>
                    <SelectValue placeholder="Grade Level" />
                  </SelectTrigger>
                  <SelectContent className="bg-white">
                    <SelectItem value="all">All</SelectItem>
                    {GRADE_LEVELS.map((grade) => (
                      <SelectItem key={grade.id.toString()} value={grade.id.toString()}>
                        {grade.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {hasActiveFilters ? (
                  <Button
                    type="button"
                    className={BTN_DANGER}
                    onClick={() => {
                      setSearchQuery("");
                      setSubjectFilter("all");
                      setGradeFilter("all");
                    }}
                  >
                    Clear Filters
                  </Button>
                ) : null}
              </div>
            </section>

            <section className="overflow-hidden rounded-lg border border-gray-200 bg-white">
              {loading ? (
                <Loader />
              ) : (
                paged.rows.map((book) => (
                  <div
                    key={book.item_id}
                    className={LIST_ROW}
                    onClick={() => {
                      setSelectedBookId(book.item_id);
                      setIsBookCopyModalOpen(true);
                    }}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-lg font-medium">{book.item_name}</span>
                      <div className="flex items-center gap-2">
                        <span className={`rounded-full px-2 py-1 text-xs font-semibold ${getBadgeColorsForString(book.subject?.name ?? "No Subject")}`}>
                          {book.subject?.name ?? "No Subject"}
                        </span>
                        <span className={`rounded-full px-2 py-1 text-xs font-semibold ${getBadgeColorsForString(formatGradeLevel(book.gl_id))}`}>
                          {formatGradeLevel(book.gl_id)}
                        </span>
                        <Pencil
                          onClick={(event) => {
                            event.stopPropagation();
                            handleOpenEditBookModal(book.item_id);
                          }}
                          className={ICON_BTN}
                          size={18}
                        />
                      </div>
                    </div>
                  </div>
                ))
              )}
              {!loading && filteredBooks.length === 0 && (
                <p className="py-8 text-center text-gray-500">No books found.</p>
              )}
            </section>
            <Pager page={paged.page} total={paged.total} onPage={setPage} />
          </div>
        </main>
      </div>

      {isAddBookModalOpen && (
        <AddBookModal
          onClose={() => setIsAddBookModalOpen(false)}
          onAdd={handleAddBooks}
          subjects={subjects}
        />
      )}

      {isEditBookModalOpen && selectedBook && (
        <EditBookModal
          onClose={handleCloseEditBookModal}
          onSave={handleSaveEditedBook}
          subjects={subjects}
          initialBook={{
            title: selectedBook.item_name,
            author: selectedBook.author || "",
            subject_id: selectedBook.subject_id ?? undefined,
            gl_id: selectedBook.gl_id,
          }}
        />
      )}

      {isBookCopyModalOpen && selectedBook && (
        <BookCopyModal
          material={selectedBook}
          onMaterialUpdated={handleMaterialUpdated}
          onClose={() => {
            setIsBookCopyModalOpen(false);
            setSelectedBookId(null);
          }}
        />
      )}
    </>
  );
};
