// Subject titles from Excel files and the database must compare equal regardless
// of case, outer spaces or repeated inner spaces ("ARALING  PANLIPUNAN" == "Araling Panlipunan").
const normalizeSubjectTitle = (value) =>
  String(value ?? "")
    .trim()
    .replace(/\s+/g, " ")
    .toLowerCase();

// Returns an error message when the uploaded file name does not end with the
// required extension (".xlsx"), otherwise null. Pure so it can be unit tested.
const getUploadExtensionError = (originalName, extension) => {
  const fileName = String(originalName || "").trim().toLowerCase();
  if (fileName.endsWith(extension)) return null;
  if (fileName.endsWith(".csv")) {
    return `CSV files are not accepted. Open the file in Excel, save it as an Excel Workbook (${extension}) and upload it again.`;
  }
  return `Invalid file type. Only ${extension} files are allowed. Save the file as ${extension} and try again.`;
};

module.exports = { normalizeSubjectTitle, getUploadExtensionError };
