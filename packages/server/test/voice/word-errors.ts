// How many words of a sentence were heard wrong (TAS3S07, KAS13): words replaced, left out and
// added, by the shortest edit distance over words, as the word error rate is defined
// (https://en.wikipedia.org/wiki/Word_error_rate). Both sides are cleaned the same way first.
// Rule 14: no installed package counts words; npm's `word-error-rate` (ISC) is at 0.0.x, last
// changed in 2022, and does no Arabic cleaning, so the few lines are written here.

export interface WordErrors {
  /** The words of what was said. */
  words: number;
  /** Replaced, left out and added words; more than `words` when much was added. */
  wrong: number;
}

/** The words of a text as they are compared. `lang` is a language or a locale. */
function wordsOf(text: string, lang: string): string[] {
  let clean = text.normalize('NFKC').toLowerCase();
  if (lang.split('-')[0] === 'ar') {
    clean = clean
      // Alef with madda, with hamza above or below, and wasla: the bare alef.
      .replace(/[\u0622\u0623\u0625\u0671]/g, '\u0627')
      // Vowel and Quran signs, and the tatweel that only stretches a word.
      .replace(
        /[\u0610-\u061a\u0640\u064b-\u065f\u0670\u06d6-\u06dc\u06df-\u06e8\u06ea-\u06ed]/g,
        '',
      );
  }
  return (
    clean
      // An apostrophe and the invisible direction marks are inside a word; other punctuation parts two.
      .replace(/['’\p{Cf}]/gu, '')
      .replace(/\p{P}/gu, ' ')
      .split(/\s+/)
      .filter((word) => word !== '')
  );
}

export function wordErrors(said: string, heard: string, lang: string): WordErrors {
  const a = wordsOf(said, lang);
  const b = wordsOf(heard, lang);
  // One row of the distance table: row[j] is the distance from the words said so far to b[0..j).
  let row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (const [i, word] of a.entries()) {
    const next = [i + 1];
    for (const [j, other] of b.entries()) {
      next.push(
        Math.min(
          (row[j] as number) + (word === other ? 0 : 1),
          (row[j + 1] as number) + 1,
          (next[j] as number) + 1,
        ),
      );
    }
    row = next;
  }
  return { words: a.length, wrong: row[b.length] as number };
}
