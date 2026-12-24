// Looks through JSON before `JSON.parse` may see it: 17 million `{}` in 50 MB would cost it 16 s and
// 1.6 GB, 4 million different keys 600 MB, and a deep value the stack. One pass without recursion
// (TIMPR-DETAILS.md, E5, G6 and G9).
import { type Budget, ReadStop } from './limits.ts';

const MAX_DEPTH = 1_000;
const KEYS_PER_TABLE = 50;
/** A double holds every integer of so many digits exactly. */
const EXACT_DIGITS = 15;

const QUOTE = 0x22;
const COMMA = 0x2c;
const MINUS = 0x2d;
const ZERO = 0x30;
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

/** Different in each process, so that no file can be made of keys that clash. */
const [SEED_A = 0, SEED_B = 0, RANDOM_A = 0, RANDOM_B = 0] = crypto.getRandomValues(
  new Uint32Array(4),
);
// Odd, so that no bit of a character is lost.
const FACTOR_A = RANDOM_A | 1;
const FACTOR_B = RANDOM_B | 1;

/** A number of 53 bits that stands for a key, since the keys themselves would fill the memory. */
function numberOf(key: string): number {
  let a = SEED_A;
  let b = SEED_B;
  for (let i = 0; i < key.length; i++) {
    const c = key.charCodeAt(i);
    a = Math.imul(a ^ c, FACTOR_A);
    b = Math.imul(b ^ c, FACTOR_B);
    // The high bits, which every character changes, into the low ones.
    a ^= a >>> 15;
    b ^= b >>> 13;
  }
  return (a >>> 0) * 2 ** 21 + (b >>> 11);
}

/** The key written as this string with its quotes, or `undefined` when an escape in it is none. */
function keyOf(written: string): string | undefined {
  if (!written.includes('\\')) return written.slice(1, -1);
  try {
    return JSON.parse(written) as string;
  } catch {
    return undefined;
  }
}

/**
 * Behind the number that begins at `at`, and whether it is an integer of too many digits. One that
 * begins with a zero is no JSON, which `JSON.parse` has to see.
 */
function numberEnd(text: string, at: number): { end: number; long: boolean } {
  const digits = text.charCodeAt(at) === MINUS ? at + 1 : at;
  let end = digits;
  while (isDigit(text.charCodeAt(end))) end++;
  const whole = end;
  while (isDigit(text.charCodeAt(end)) || isNumberSign(text.charCodeAt(end))) end++;
  const long = end === whole && whole - digits > EXACT_DIGITS && text.charCodeAt(digits) !== ZERO;
  return { end, long };
}

/** What may come next: a value; a value, key or end just after an opening; a key; a comma or end. */
type Due = 'value' | 'first' | 'key' | 'next';

/**
 * `invalid`: no JSON. `deep`: more than 1,000 levels, found before the rest is looked at. Else the
 * text may go to `JSON.parse`, which alone judges the escapes and the form of a number, and
 * `longIntegers` says where the integers begin that a double may change, in ascending order. They are
 * no more than `maxCells` and the values directly under a top-level key.
 *
 * Throws a `ReadStop` for more than `maxRows` elements in the top array or in an array directly
 * under a key of the top object, and for more top-level keys than 50 times `maxTables`. The values
 * below these and the different keys are taken from the budget, which every entry of a zip shares. A
 * row that holds nothing counts as one value: a scalar, an empty object or an empty list.
 */
export function scanJson(
  text: string,
  budget: Budget,
): 'invalid' | 'deep' | { longIntegers: number[] } {
  const { limits } = budget;
  /** For each open level whether it is an object; level 0 is the document. */
  const isObject = new Uint8Array(MAX_DEPTH + 1);
  let depth = 0;
  let due: Due = 'value';
  const longIntegers: number[] = [];
  let rows = 0;
  let keys = 0;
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
        if (due === 'first' && depth === rowLevel() + 1 && !isObject[depth - 1]) budget.takeValue();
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
      const start = at;
      at = stringEnd(text, start);
      if (at < 0) return 'invalid';
      const key = keyOf(text.slice(start, at));
      while (isSpace(text.charCodeAt(at))) at++;
      if (text.charCodeAt(at) !== COLON) return 'invalid';
      at++;
      if (key === undefined) return 'invalid';
      if (depth === 1 && ++keys > limits.maxTables * KEYS_PER_TABLE)
        throw new ReadStop('too_many_tables', 'maxTables');
      budget.takeKey(numberOf(key), key.length);
      due = 'value';
      continue;
    }

    if (depth > 0 && depth === rowLevel() && !isObject[depth]) {
      if (++rows > limits.maxRows) throw new ReadStop('too_many_rows', 'maxRows');
      if (c !== OPEN_OBJECT && c !== OPEN_ARRAY) budget.takeValue();
    } else if (depth > 1) budget.takeValue();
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
      if (long) longIntegers.push(at);
      at = end;
    } else {
      const word = ['true', 'false', 'null'].find((w) => text.startsWith(w, at));
      if (!word) return 'invalid';
      at += word.length;
    }
  }
  return due === 'next' && depth === 0 ? { longIntegers } : 'invalid';
}
