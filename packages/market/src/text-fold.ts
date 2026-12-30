// The one form in which free text, identifiers and names are searched (Q56.1808).

/**
 * The searched form of a text and, for each of its UTF-16 units, where the character it came from
 * begins and ends in the text as given.
 */
export type Folded = Readonly<{ text: string; from: readonly number[]; to: readonly number[] }>;

const UNSEEN = /[\p{Default_Ignorable_Code_Point}\p{Surrogate}]|(?!\s)\p{Cc}/u;
const MARK = /\p{M}/u;
const DIGIT = /\p{Nd}/u;

/** The value of a decimal digit of any script: such digits stand in rows of ten from zero up. */
function digit(c: string): string {
  const code = c.codePointAt(0) ?? 0;
  let zero = code;
  while (DIGIT.test(String.fromCodePoint(zero - 1))) zero -= 1;
  return String((code - zero) % 10);
}

/** What one given character is searched as: nothing, one character or several. */
function foldCharacter(c: string): string {
  if (c >= ' ' && c < '\u007f') return c.toLowerCase();
  if (UNSEEN.test(c)) return '';
  let out = '';
  for (const part of c.normalize('NFKD')) {
    if (UNSEEN.test(part) || MARK.test(part)) continue;
    out += DIGIT.test(part) ? digit(part) : part.toLowerCase().replace(/ς/g, 'σ');
  }
  return out;
}

/** NFKD without marks and unseen characters, every digit as 0 to 9, lower case. */
export function fold(given: string): Folded {
  let text = '';
  const from: number[] = [];
  const to: number[] = [];
  let at = 0;
  // Where the last character that is searched for begins in the searched form.
  let last = 0;
  for (const c of given) {
    const end = at + c.length;
    const folded = foldCharacter(c);
    if (folded !== '') last = from.length;
    for (let i = 0; i < folded.length; i += 1) {
      from.push(at);
      to.push(end);
    }
    text += folded;
    // A mark belongs to the letter before it, so a hit that ends in that letter holds the mark, also
    // when an unseen character stands between the two.
    if (folded === '' && !UNSEEN.test(c)) {
      for (let i = last; i < to.length; i += 1) to[i] = end;
    }
    at = end;
  }
  return { text, from, to };
}

/** A part of a searched form, from `start` up to but not with `end`. */
export type Span = readonly [start: number, end: number];
