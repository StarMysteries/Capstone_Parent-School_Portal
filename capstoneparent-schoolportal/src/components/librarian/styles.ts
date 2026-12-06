// Shared librarian UI class constants. Palette: primary = --button-green, secondary = gray, destructive = red.
const base =
  "cursor-pointer transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 active:scale-[0.98] disabled:pointer-events-auto disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:brightness-100 disabled:active:scale-100";

export const BTN_PRIMARY = `${base} bg-(--button-green) text-white hover:bg-(--button-hover-green) hover:brightness-90 focus-visible:ring-(--button-green)`;
export const BTN_SECONDARY = `${base} bg-gray-200 text-gray-800 hover:bg-gray-300 focus-visible:ring-gray-400`;
export const BTN_DANGER = `${base} bg-red-600 text-white hover:bg-red-700 focus-visible:ring-red-500`;
export const BTN_MODAL = "px-8 py-3 text-lg rounded-full";
export const BTN_PAGE = "px-6 py-2 font-semibold";
export const BTN_SM = "rounded-md px-4 py-2 text-sm font-semibold";

export const ICON_BTN =
  "box-content cursor-pointer rounded-md p-1.5 text-(--button-green) transition-colors hover:bg-green-100 hover:text-green-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-(--button-green) active:bg-green-200";

export const INPUT_CLS =
  "rounded-md border border-gray-300 bg-white transition-colors placeholder:text-gray-400 hover:border-gray-400 focus:outline-none focus:ring-2 focus:ring-(--button-green) focus:border-(--button-green) disabled:cursor-not-allowed disabled:bg-gray-100 disabled:opacity-60";

export const LIST_ROW =
  "cursor-pointer border-b border-gray-200 px-4 py-4 last:border-b-0 transition-colors hover:bg-gray-50 active:bg-gray-100 focus-visible:outline-none focus-visible:bg-gray-50 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-(--button-green)";

export const SELECT_TRIGGER = "w-40 cursor-pointer bg-white transition-colors hover:border-gray-400 focus-visible:ring-2 focus-visible:ring-(--button-green)";
