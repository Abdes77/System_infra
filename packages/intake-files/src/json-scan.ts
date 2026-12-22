// Looks through JSON before `JSON.parse` may see it: 17 million `{}` in 50 MB would cost it 16 s and
// 1.6 GB, and a deep value the stack. One pass without recursion (TIMPR-DETAILS.md, E5 and G6).
import { ReadStop } from './limits.ts';
import type { ReadLimits } from './result.ts';

const MAX_DEPTH = 1_000;
const KEYS_PER_TABLE = 50;
/** A double holds every integer of so many digits exactly. */
const EXACT_DIGITS = 15;

const QUOTE = 0x22;
const COMMA = 0x2c;
const MINUS = 0x2d;
const COLON = 0x3a;
const OPEN_ARRAY = 0x5b;
const BACKSLASH = 0x5c;
const CLOSE_ARRAY = 0x5d;
const OPEN_OBJECT = 0x7b;
const CLOSE_OBJECT = 0x7d;

const isSpace = (c: number) => c === 0x20 || c === 0x0a || c === 0x0d || c === 0x09;
const isDigit = (c: number) => c >= 0x30 && c <= 0x39;
/** `+`, `-`, `.`, `E` and `e`, which make a number no plain integer unless a `-` comes first. */
const isNumberSign = (c: number) =>
  c === 0x2b || c === MINUS || c === 0x2e || c === 0x45 || c === 0x65;

/** Behind the closing quote of the string that opens at `at`, or -1. */
function stringEnd(text: string, at: number): number {
  for (let i = at + 1; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (c === QUOTE) return i + 1;
    if (c === BACKSLASH) i++;
    else if (c < 0x20) return -1;
  }
  return -1;
}

/** Behind the number that begins at `at`, and whether it is an integer of too many digits. */
function numberEnd(text: string, at: number): { end: number; long: boolean } {
  const digits = text.charCodeAt(at) === MINUS ? at + 1 : at;
  let end = digits;
  while (isDigit(text.charCodeAt(end))) end++;
  const whole = end;
  while (isDigit(text.charCodeAt(end)) || isNumberSign(text.charCodeAt(end))) end++;
  return { end, long: end === whole && whole - digits > EXACT_DIGITS };
}

/** What may come next: a value; a value, key or end just after an opening; a key; a comma or end. */
type Due = 'value' | 'first' | 'key' | 'next';

/**
 * `invalid`: no JSON. `deep`: more than 1,000 levels, found before the rest is looked at. Else the
 * text may go to `JSON.parse`, which alone judges the escapes and the form of a number, and
 * `longIntegers` says whether a double would change an integer in it.
 *
 * Throws a `ReadStop` for more than `maxRows` elements in the top array or in an array directly
 * under a key of the top object, for more top-level keys than 50 times `maxTables`, and for more
 * than `maxCells` values below these. A row that holds nothing counts as one value: a scalar, an
 * empty object or an empty list.
 */
export function scanJson(
  text: string,
  limits: Readonly<ReadLimits>,
): 'invalid' | 'deep' | { longIntegers: boolean } {
  /** For each open level whether it is an object; level 0 is the document. */
  const isObject = new Uint8Array(MAX_DEPTH + 1);
  let depth = 0;
  let due: Due = 'value';
  let longIntegers = false;
  let rows = 0;
  let keys = 0;
  let values = 0;
  const takeValue = () => {
    if (++values > limits.maxCells) throw new ReadStop('too_many_cells', 'maxCells');
  };
  /** The level whose elements are rows. */
  const rowLevel = () => (isObject[1] ? 2 : 1);

  let at = 0;
  while (at < text.length) {
    const c = text.charCodeAt(at);
    if (isSpace(c)) {
      at++;
      continue;
    }
    if (due === 'first' || due === 'next') {
      if (depth > 0 && c === (isObject[depth] ? CLOSE_OBJECT : CLOSE_ARRAY)) {
        // An empty list costs `JSON.parse` as much as an empty object, and a scalar is counted below.
        if (due === 'first' && depth === rowLevel() + 1 && !isObject[depth - 1]) takeValue();
        depth--;
        due = 'next';
        at++;
        continue;
      }
      if (due === 'next') {
        if (depth === 0 || c !== COMMA) return 'invalid';
        at++;
      }
      due = isObject[depth] ? 'key' : 'value';
      continue;
    }
    if (due === 'key') {
      if (c !== QUOTE) return 'invalid';
      at = stringEnd(text, at);
      if (at < 0) return 'invalid';
      while (isSpace(text.charCodeAt(at))) at++;
      if (text.charCodeAt(at) !== COLON) return 'invalid';
      at++;
      if (depth === 1 && ++keys > limits.maxTables * KEYS_PER_TABLE)
        throw new ReadStop('too_many_tables', 'maxTables');
      due = 'value';
      continue;
    }

    if (depth > 0 && depth === rowLevel() && !isObject[depth]) {
      if (++rows > limits.maxRows) throw new ReadStop('too_many_rows', 'maxRows');
      if (c !== OPEN_OBJECT && c !== OPEN_ARRAY) takeValue();
    } else if (depth > 1) takeValue();
    due = 'next';
    if (c === OPEN_OBJECT || c === OPEN_ARRAY) {
      if (++depth > MAX_DEPTH) return 'deep';
      isObject[depth] = c === OPEN_OBJECT ? 1 : 0;
      if (depth === 2 && isObject[1]) rows = 0;
      due = 'first';
      at++;
    } else if (c === QUOTE) {
      at = stringEnd(text, at);
      if (at < 0) return 'invalid';
    } else if (isDigit(c) || c === MINUS) {
      const { end, long } = numberEnd(text, at);
      longIntegers ||= long;
      at = end;
    } else {
      const word = ['true', 'false', 'null'].find((w) => text.startsWith(w, at));
      if (!word) return 'invalid';
      at += word.length;
    }
  }
  return due === 'next' && depth === 0 ? { longIntegers } : 'invalid';
}
