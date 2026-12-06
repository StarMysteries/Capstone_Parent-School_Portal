// Server-side page size: default 10, never more than `max` rows per query.
const clampLimit = (limit, max = 1000) => {
  const n = parseInt(limit, 10);
  return Number.isNaN(n) || n < 1 ? 10 : Math.min(n, max);
};

module.exports = { clampLimit };
