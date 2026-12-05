export const GRADE_LEVELS = [
  { id: 1, label: "Kindergarten" },
  { id: 2, label: "Grade 1" },
  { id: 3, label: "Grade 2" },
  { id: 4, label: "Grade 3" },
  { id: 5, label: "Grade 4" },
  { id: 6, label: "Grade 5" },
  { id: 7, label: "Grade 6" },
];

export function formatGradeLevel(glId: number): string {
  const found = GRADE_LEVELS.find((grade) => grade.id === glId);
  return found ? found.label : `Grade ${glId}`;
}

export function getBadgeColorsForString(str: string | undefined | null): string {
  if (!str) return "bg-gray-100 text-gray-700";

  const colors = [
    "bg-red-100 text-red-700",
    "bg-orange-100 text-orange-700",
    "bg-amber-100 text-amber-700",
    "bg-green-100 text-green-700",
    "bg-emerald-100 text-emerald-700",
    "bg-teal-100 text-teal-700",
    "bg-cyan-100 text-cyan-700",
    "bg-sky-100 text-sky-700",
    "bg-blue-100 text-blue-700",
    "bg-indigo-100 text-indigo-700",
    "bg-violet-100 text-violet-700",
    "bg-purple-100 text-purple-700",
    "bg-fuchsia-100 text-fuchsia-700",
    "bg-pink-100 text-pink-700",
    "bg-rose-100 text-rose-700",
  ];

  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    hash = str.charCodeAt(i) + ((hash << 5) - hash);
  }

  const index = Math.abs(hash) % colors.length;
  return colors[index];
}

export const PAGE_SIZE = 10;

// Mirrors backend/src/services/copyLimit.js, which enforces it.
export const MAX_COPIES_PER_TITLE = 500;

/** Slices one page; a page past the end (list shrank) falls back to the last one. */
export const paginate = <T>(items: T[], page: number) => {
  const current = Math.min(page, Math.max(1, Math.ceil(items.length / PAGE_SIZE)));
  const start = (current - 1) * PAGE_SIZE;
  return { page: current, total: items.length, rows: items.slice(start, start + PAGE_SIZE) };
};

type CategoryLike = { category_id: number; category_name: string; status: string };

/** Categories offered in create/edit dropdowns; `keepId` is the record's current one. */
export const assignableCategories = <T extends CategoryLike>(categories: T[], keepId?: number) =>
  categories.filter((c) => c.status === "ACTIVE" || c.category_id === keepId);

export const defaultBookCategoryId = (categories: CategoryLike[]) => {
  const active = assignableCategories(categories);
  const named = active.find((c) =>
    ["books", "book", "textbooks", "textbook"].includes(c.category_name.trim().toLowerCase()),
  );
  return (named ?? active[0])?.category_id;
};

const COPY_PREFIX: Record<string, string> = { Book: "BK", Learning_Resource: "LM" };

/** Printed copy ID, e.g. BK-0012-01 or LM-0015-01. */
export const formatCopyCode = (itemType: string, itemId: number, copyCode: number) =>
  `${COPY_PREFIX[itemType] ?? "XX"}-${String(itemId).padStart(4, "0")}-${String(copyCode).padStart(2, "0")}`;

/** Copy ID order: type prefix (BK before LM), item id, copy number, all numeric. */
export const compareCopies = (
  a: { item_id: number; copy_code: number; item_type?: string },
  b: { item_id: number; copy_code: number; item_type?: string },
) =>
  (COPY_PREFIX[a.item_type ?? ""] ?? "XX").localeCompare(COPY_PREFIX[b.item_type ?? ""] ?? "XX") ||
  a.item_id - b.item_id ||
  a.copy_code - b.copy_code;

/** Filters copies by copy number or formatted ID (case-insensitive) and slices the current page. */
export const pageCopies = <T extends { copy_code: number; item_id: number }>(
  copies: T[],
  search: string,
  page: number,
  itemType: string,
) => {
  const q = search.trim().toLowerCase();
  const matching = q
    ? copies.filter(
        (c) =>
          String(c.copy_code).includes(q) ||
          formatCopyCode(itemType, c.item_id, c.copy_code).toLowerCase().includes(q),
      )
    : copies;
  return paginate([...matching].sort(compareCopies), page);
};
