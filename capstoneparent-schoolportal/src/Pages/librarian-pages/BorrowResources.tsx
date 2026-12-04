import { useEffect, useState } from "react";
import { Search } from "lucide-react";
import { NavbarLibrarian } from "@/components/librarian/NavbarLibrarian";
import BorrowCopyModal from "@/components/librarian/BorrowCopyModal";
import { Loader } from "@/components/ui/Loader";
import { libraryApi } from "@/lib/api/libraryApi";
import type { LearningMaterial } from "@/lib/api/types";
import { formatGradeLevel, getBadgeColorsForString } from "@/lib/libraryHelpers";

const TYPE_OPTIONS = [
  { value: "all", label: "Books & Learning Resources" },
  { value: "Book", label: "Books" },
  { value: "Learning_Resource", label: "Learning Resources" },
];

export const BorrowResources = () => {
  const [items, setItems] = useState<LearningMaterial[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [type, setType] = useState("all");
  const [selectedId, setSelectedId] = useState<number | null>(null);

  useEffect(() => {
    libraryApi
      .getAllMaterials({ limit: 1000 })
      .then((response) => setItems(response.data))
      .finally(() => setLoading(false));
  }, []);

  const handleUpdated = (updated: LearningMaterial) =>
    setItems((current) => current.map((m) => (m.item_id === updated.item_id ? updated : m)));

  // Items with no available copy cannot be borrowed, so they are not listed.
  const borrowable = items.filter(
    (m) =>
      (type === "all" || m.item_type === type) &&
      m.item_name.toLowerCase().includes(search.toLowerCase()) &&
      (m.copies || []).some((c) => c.status === "AVAILABLE"),
  );
  const selected = items.find((m) => m.item_id === selectedId);

  return (
    <div className="min-h-screen">
      <NavbarLibrarian />
      <main className="mx-auto max-w-6xl px-4 py-12">
        <div className="rounded-lg bg-white p-8 shadow-md">
          <h1 className="mb-6 text-3xl font-bold">Borrow Resources</h1>
          <div className="mb-6 flex flex-col gap-4 md:flex-row">
            <div className="relative flex-1">
              <Search className="absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-gray-400" />
              <input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Search book or learning resource..."
                className="w-full rounded-md border border-gray-300 py-2 pl-10 pr-4 hover:border-gray-400 focus:outline-none focus:ring-2 focus:ring-(--button-green)"
              />
            </div>
            <select
              value={type}
              onChange={(event) => setType(event.target.value)}
              className="cursor-pointer rounded-md border border-gray-300 bg-white px-4 py-2 hover:border-gray-400 focus:outline-none focus:ring-2 focus:ring-(--button-green)"
            >
              {TYPE_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </div>

          <section className="overflow-hidden rounded-lg border border-gray-200 bg-white">
            {loading ? (
              <Loader />
            ) : (
              borrowable.map((m) => (
                <button
                  type="button"
                  key={m.item_id}
                  onClick={() => setSelectedId(m.item_id)}
                  className="flex w-full cursor-pointer items-center justify-between border-b border-gray-200 px-4 py-4 text-left last:border-b-0 hover:bg-gray-50"
                >
                  <span className="text-lg font-medium">{m.item_name}</span>
                  <span className="flex items-center gap-2">
                    <span className="rounded-full bg-green-100 px-2 py-1 text-xs font-semibold text-green-700">
                      {m.copies!.filter((c) => c.status === "AVAILABLE").length} available
                    </span>
                    <span
                      className={`rounded-full px-2 py-1 text-xs font-semibold ${getBadgeColorsForString(formatGradeLevel(m.gl_id))}`}
                    >
                      {formatGradeLevel(m.gl_id)}
                    </span>
                  </span>
                </button>
              ))
            )}
            {!loading && borrowable.length === 0 && (
              <p className="py-8 text-center text-gray-500">Nothing available to borrow.</p>
            )}
          </section>
        </div>
      </main>

      {selected && (
        <BorrowCopyModal
          material={selected}
          onMaterialUpdated={handleUpdated}
          onClose={() => setSelectedId(null)}
        />
      )}
    </div>
  );
};
