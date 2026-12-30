// The one form in which free text, identifiers and names are searched (Q56.1808).
import { isHidden } from './form.ts';

/**
 * The searched form of a text and, for each of its UTF-16 units, where the character it came from
 * begins and ends in the text as given.
 */
export type Folded = Readonly<{
  text: string;
  from: Readonly<ArrayLike<number>>;
  to: Readonly<ArrayLike<number>>;
}>;

const BREAK = /[\t-\r\u2028\u2029]/;
const MARK = /\p{M}/u;
const DIGIT = /\p{Nd}/u;

/** Unseen and no space either: it parts nothing. */
const isUnseen = (c: string) => isHidden(c.codePointAt(0) as number) && !BREAK.test(c);

/** The value of a decimal digit of any script: such digits stand in rows of ten from zero up. */
function digit(c: string): string {
  const code = c.codePointAt(0) ?? 0;
  let zero = code;
  while (DIGIT.test(String.fromCodePoint(zero - 1))) zero -= 1;
  return String((code - zero) % 10);
}

/** What characters are searched as, so that one that comes again is not worked out again. */
const known = new Map<string, string>();
const MAX_KNOWN = 4_096;

/** What one given character is searched as: nothing, one character or several. */
function foldCharacter(c: string): string {
  if (c >= ' ' && c < '\u007f') return c.toLowerCase();
  let folded = known.get(c);
  if (folded === undefined) {
    folded = foldOther(c);
    if (known.size >= MAX_KNOWN) known.clear();
    known.set(c, folded);
  }
  return folded;
}

/** In capitals some letters are written as others: ß and ẞ as SS, ı as I, ς as Σ. */
const capital = (letter: string) => letter.toLowerCase().toUpperCase();

function foldOther(c: string): string {
  if (isUnseen(c)) return '';
  let out = '';
  for (const part of c.normalize('NFKD')) {
    if (isUnseen(part) || MARK.test(part)) continue;
    out += DIGIT.test(part) ? digit(part) : capital(part).toLowerCase();
  }
  return out;
}

/** NFKD without marks and unseen characters, every digit as 0 to 9, lower case. */
export function fold(given: string): Folded {
  const characters = [...given];
  const parts = characters.map(foldCharacter);
  const text = parts.join('');
  const from = new Uint32Array(text.length);
  const to = new Uint32Array(text.length);
  let at = 0;
  // The part of the searched form that the last character searched for makes.
  let last = 0;
  let next = 0;
  for (const [i, c] of characters.entries()) {
    const folded = parts[i] as string;
    const end = at + c.length;
    if (folded !== '') {
      last = next;
      next += folded.length;
      for (let unit = last; unit < next; unit += 1) {
        from[unit] = at;
        to[unit] = end;
      }
    } else if (!isUnseen(c)) {
      // A mark belongs to the letter before it, so a hit that ends in that letter holds the mark,
      // also when an unseen character stands between the two.
      to.fill(end, last, next);
    }
    at = end;
  }
  return { text, from, to };
}

/** A part of a searched form, from `start` up to but not with `end`. */
export type Span = readonly [start: number, end: number];
