// PH school years start in June. A student may borrow when their latest school-year start is the
// ongoing school year, or the current calendar year (pre-enrolled for the upcoming one).
// Returns { allowed, latest, message }.
function checkBorrowEligibility(schoolYearStarts, now = new Date()) {
  const years = (schoolYearStarts || []).map(Number).filter(Number.isFinite);
  if (years.length === 0) {
    return { allowed: false, latest: null, message: "This student cannot borrow: no school year record found." };
  }
  const latest = Math.max(...years);
  const manila = new Date(now.getTime() + 8 * 60 * 60 * 1000);
  const year = manila.getUTCFullYear();
  const schoolYear = manila.getUTCMonth() >= 5 ? year : year - 1;
  if (latest === schoolYear || latest === year) return { allowed: true, latest, message: null };
  return {
    allowed: false,
    latest,
    message: `This student cannot borrow: their latest school year (${latest}) is not the current school year.`,
  };
}

module.exports = { checkBorrowEligibility };
