// Mirrored by MAX_COPIES_PER_TITLE in src/lib/libraryHelpers.ts (a test keeps them equal).
const MAX_COPIES_PER_TITLE = 500;
const COPY_LIMIT_PREFIX = "Copy limit reached";

/** Returns an error message when adding `quantity` copies would pass the cap, else null. */
const copyCapError = (existing, quantity) => {
  const remaining = Math.max(0, MAX_COPIES_PER_TITLE - existing);
  if (quantity <= remaining) return null;
  return `${COPY_LIMIT_PREFIX}: a title can have at most ${MAX_COPIES_PER_TITLE} copies. This one has ${existing}, so ${remaining} more can be added.`;
};

module.exports = { MAX_COPIES_PER_TITLE, COPY_LIMIT_PREFIX, copyCapError };
