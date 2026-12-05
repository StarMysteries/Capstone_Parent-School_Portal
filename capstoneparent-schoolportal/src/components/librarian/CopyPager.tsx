import React from "react";
import { COPIES_PER_PAGE } from "@/lib/libraryHelpers";
import { ChevronLeft, ChevronRight, Search } from "lucide-react";

export const CopySearch: React.FC<{
  value: string;
  onChange: (value: string) => void;
}> = ({ value, onChange }) => (
  <div className="relative min-w-48 flex-1">
    <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
    <input
      type="text"
      inputMode="numeric"
      value={value}
      onChange={(event) => onChange(event.target.value)}
      placeholder="Search copy number..."
      className="w-full rounded-md border border-gray-300 bg-white py-2 pl-9 pr-3 text-sm hover:border-gray-400 focus:outline-none focus:ring-2 focus:ring-(--button-green) transition-colors"
    />
  </div>
);

export const CopyPager: React.FC<{
  page: number;
  total: number;
  onPage: (page: number) => void;
}> = ({ page, total, onPage }) => {
  const pages = Math.max(1, Math.ceil(total / COPIES_PER_PAGE));
  if (total <= COPIES_PER_PAGE) return null;
  const btn =
    "inline-flex cursor-pointer items-center gap-1 rounded-md border border-gray-300 px-3 py-1 text-sm font-medium text-gray-700 transition-colors hover:bg-gray-100 active:bg-gray-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-(--button-green) disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-transparent";
  return (
    <div className="flex items-center justify-between pt-2">
      <button type="button" className={btn} disabled={page <= 1} onClick={() => onPage(page - 1)}>
        <ChevronLeft className="h-4 w-4" /> Prev
      </button>
      <span className="text-sm text-gray-600">
        Page {page} of {pages}
      </span>
      <button type="button" className={btn} disabled={page >= pages} onClick={() => onPage(page + 1)}>
        Next <ChevronRight className="h-4 w-4" />
      </button>
    </div>
  );
};
