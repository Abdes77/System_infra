// What comes out of the release as a text (names of files, ids, categories, datasets, licences, and
// errors that hold one) on its way to the log, to the summary of the workflow and into the row of the
// release. The release is somebody else's: a name in it may be made to be read as something other
// than a name, or be very long. Every such text goes through here, and nothing else cleans one.

/** Of a text nothing beyond this is looked at. */
const READ_LENGTH = 2000;
const NAME_LENGTH = 100;
/** So many names are told apart while they are counted; what comes after counts as one. */
const NAMES_KEPT = 1000;
export const NAMES_SHOWN = 50;
const OTHERS = '(others)';

const ADDRESSES = /[a-z][a-z0-9+.-]*:\/\/\S*/gi;

/**
 * A text as one short line that nothing takes for its own: no control character and no line break, no
 * address, no sign with which Markdown or HTML begins something, and no `::` or `##[`, with which a
 * line of a log speaks to GitHub's runner. The same text again when it is cleaned twice.
 * @param {unknown} text
 * @param {number} [length] in characters
 * @returns {string} never empty
 */
export function cleanName(text, length = NAME_LENGTH) {
  const line = String(text)
    .slice(0, READ_LENGTH)
    .toWellFormed()
    .replace(ADDRESSES, '(address)')
    .replace(/[\p{C}\p{Z}\s|<>[\]`*\\]+/gu, ' ')
    .replace(/:(\s*:)+/g, ':')
    // `http:://` has only now become one.
    .replace(ADDRESSES, '(address)')
    .trim();
  if (line === '') return '(unreadable)';
  // No text is longer in characters than in code units.
  const characters = line.length > length ? [...line] : [];
  return characters.length > length ? `${characters.slice(0, length).join('').trim()}…` : line;
}

/**
 * Counts `rows` for a name of the release, under its cleaned form.
 * @param {Map<string, number>} counts
 * @param {unknown} name
 * @param {number} [rows]
 */
export function countName(counts, name, rows = 1) {
  const clean = cleanName(name);
  const key = counts.has(clean) || counts.size < NAMES_KEPT ? clean : OTHERS;
  counts.set(key, (counts.get(key) ?? 0) + rows);
}

/**
 * The most frequent names, the first ones first; the same for every order they were counted in.
 * @param {Map<string, number>} counts
 * @returns {Record<string, number>}
 */
export const mostFrequent = (counts) =>
  Object.fromEntries(
    [...counts].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, NAMES_SHOWN),
  );
