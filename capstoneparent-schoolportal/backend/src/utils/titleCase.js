// Already-capitalised prefixes such as "McDonald" or "DeLeon" are intentional.
const COMPOUND_SURNAME = /^(Mc|Mac|De|Di|La)\p{Lu}\p{Ll}+$/u;
const ROMAN_SUFFIX = /^(ii|iii|iv)[.,]?$/i;

const titleCaseWord = (word) => {
  if (COMPOUND_SURNAME.test(word)) return word;
  if (ROMAN_SUFFIX.test(word)) return word.toUpperCase();
  return word.toLowerCase().replace(/(^|[-.('\u2019])(\p{L})/gu, (_, sep, letter) => sep + letter.toUpperCase());
};

/** Title Case for a person's name. Non-strings are returned unchanged. */
const toTitleCaseName = (value) =>
  typeof value === "string"
    ? value.normalize("NFC").trim().split(/\s+/).map(titleCaseWord).join(" ")
    : value;

/** UPPERCASE for a student's name. Non-strings are returned unchanged. */
const toUpperCaseName = (value) =>
  typeof value === "string" ? value.normalize("NFC").trim().replace(/\s+/g, " ").toUpperCase() : value;

module.exports = { toTitleCaseName, toUpperCaseName };
