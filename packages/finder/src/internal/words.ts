// Texts as lists of words, and the search for phrases in them.

/** Apostrophes and single quotes, also the accents typed for them. */
const APOSTROPHES = /[\u2018\u2019\u201A\u201B\u2032\u2039\u203A\u02BC\u00B4\u0060]/g;
/** Double quotes, the French and Nordic ones included. */
const QUOTES = /[\u201C\u201D\u201E\u201F\u2033\u00AB\u00BB]/g;
const WORD = /[\p{L}\p{M}\p{N}]+(?:'[\p{L}\p{M}\p{N}]+)*/gu;

const plainQuotes = (text: string) => text.replace(APOSTROPHES, "'").replace(QUOTES, '"');

export function foldText(text: string): string {
  return (
    // Before NFKC, which would take `´` and `″` apart, and after it, since it makes new ones: a
    // full-width backtick becomes a plain one, `ŉ` becomes U+02BC and `n`.
    plainQuotes(plainQuotes(text).normalize('NFKC'))
      .toLowerCase()
      // Lower case can undo the composed form.
      .normalize('NFKC')
      .replace(/\s+/g, ' ')
      .trim()
  );
}

export function wordsOf(text: string): string[] {
  return foldText(text).match(WORD) ?? [];
}

/** A `|`-separated text to word lists; a part without a word is dropped. */
export function phraseList(joined: string): string[][] {
  return joined
    .split('|')
    .map(wordsOf)
    .filter((phrase) => phrase.length > 0);
}

/**
 * The phrases of `lists` in `words` (both as `wordsOf` gives them). At each place the longest
 * phrase of any list wins, the first named list among equals, and the search goes on behind it.
 */
export function findPhrases(
  words: readonly string[],
  lists: Record<string, string[][]>,
): { list: string; start: number; length: number }[] {
  const found: { list: string; start: number; length: number }[] = [];
  const named = Object.entries(lists);
  let start = 0;
  while (start < words.length) {
    let list = '';
    let length = 0;
    for (const [name, phrases] of named) {
      for (const phrase of phrases) {
        if (phrase.length > length && phrase.every((word, i) => words[start + i] === word)) {
          list = name;
          length = phrase.length;
        }
      }
    }
    if (length > 0) found.push({ list, start, length });
    start += length || 1;
  }
  return found;
}
