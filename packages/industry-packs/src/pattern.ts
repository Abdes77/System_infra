// The patterns of identification numbers (Q48.105), and the names of check digits.
//
// The grammar. A pattern is at most `PACK_LIMITS.pattern` characters (`length`), read by code
// points:
//
//   pattern    = [ "^" ] item { item } [ "$" ]
//   item       = atom [ "{" n "}" | "{" n "," m "}" ]
//   atom       = literal | "[" part { part } "]"
//   part       = literal | letter "-" letter | digit "-" digit
//   literal    = one upper-case letter of any script (general category Lu) or a digit 0 to 9
//
// `^` and `$` have no meaning of their own: a pattern always describes the whole value. A range has
// both ends in A to Z or both in 0 to 9 (other letters have no common order), its start not after
// its end. `n` and `m` are whole numbers from 0 to 64 without leading zeros, n <= m and m >= 1. The
// least length of a value may not pass 64. Everything else is refused: lower case, groups, `|`,
// `*`, `+`, `?`, `.`, `\`, `{n,}`, `[^`, spaces and any other sign.
//
// The matcher is our own and never backtracks; text of a pack never becomes a regular expression
// of the language (the two below are literals of our own code and see one character at a time).

import { CHECK_NAMES, type CheckName, PACK_LIMITS } from './lists.ts';

/** The most a count may say, and the most characters a value must have at least. */
const MOST = 64;

const UPPER = /^\p{Lu}$/u;
const DIGIT = /^[0-9]$/;

/** The code points from the first to the last, both included. */
type Range = readonly [number, number];

/** One character of the spread-out pattern: `x{2,4}` is two places that must and two that may. */
export interface PatternPlace {
  readonly ranges: readonly Range[];
  readonly optional: boolean;
}

/**
 * A pattern the matcher reads: frozen plain data, no function. Its places are never more than the
 * items a text of 100 characters can hold, times 64.
 */
export interface CompiledPattern {
  readonly places: readonly PatternPlace[];
}

const isLiteral = (c: string): boolean => DIGIT.test(c) || UPPER.test(c);
const point = (c: string): number => c.codePointAt(0) as number;
const within = (c: string, from: string, to: string): boolean => c >= from && c <= to;

const rangeOf = (from: string, to: string): Range => Object.freeze([point(from), point(to)]);

/** One atom at `at`: its ranges and the index after it. */
function readAtom(chars: readonly string[], at: number): { ranges: Range[]; end: number } | null {
  const first = chars[at] as string;
  if (first !== '[') {
    return isLiteral(first) ? { ranges: [rangeOf(first, first)], end: at + 1 } : null;
  }
  const ranges: Range[] = [];
  let i = at + 1;
  while (i < chars.length && chars[i] !== ']') {
    const from = chars[i] as string;
    if (!isLiteral(from)) return null;
    let to = from;
    if (chars[i + 1] === '-') {
      to = chars[i + 2] ?? '';
      const letters = within(from, 'A', 'Z') && within(to, 'A', 'Z');
      const digits = within(from, '0', '9') && within(to, '0', '9');
      // `to` is one character here: '' is in neither.
      if ((!letters && !digits) || from > to) return null;
      i += 3;
    } else {
      i += 1;
    }
    ranges.push(rangeOf(from, to));
  }
  if (chars[i] !== ']' || ranges.length === 0) return null;
  return { ranges, end: i + 1 };
}

/** A count from 0 to 64 without leading zeros at `at`. */
function readCount(chars: readonly string[], at: number): { n: number; end: number } | null {
  let i = at;
  let text = '';
  while (i < chars.length && DIGIT.test(chars[i] as string)) text += chars[i++];
  if (text === '' || (text.length > 1 && text.startsWith('0')) || Number(text) > MOST) return null;
  return { n: Number(text), end: i };
}

/** `{n}` or `{n,m}` at `at`; an item without one stands once. */
function readRepeat(
  chars: readonly string[],
  at: number,
): { min: number; max: number; end: number } | null {
  if (chars[at] !== '{') return { min: 1, max: 1, end: at };
  const low = readCount(chars, at + 1);
  if (low === null) return null;
  let high = low;
  if (chars[low.end] === ',') {
    const second = readCount(chars, low.end + 1);
    if (second === null) return null;
    high = second;
  }
  if (chars[high.end] !== '}' || low.n > high.n || high.n < 1) return null;
  return { min: low.n, max: high.n, end: high.end + 1 };
}

/** The pattern as data, or null: longer than 100 characters or not of the grammar. */
export function parsePattern(pattern: unknown): CompiledPattern | null {
  if (typeof pattern !== 'string' || pattern.length > PACK_LIMITS.pattern) return null;
  const chars: string[] = [];
  for (const c of pattern) chars.push(c);
  if (chars[0] === '^') chars.shift();
  if (chars[chars.length - 1] === '$') chars.pop();

  const places: PatternPlace[] = [];
  let least = 0;
  let at = 0;
  while (at < chars.length) {
    const atom = readAtom(chars, at);
    if (atom === null) return null;
    const repeat = readRepeat(chars, atom.end);
    if (repeat === null) return null;
    least += repeat.min;
    if (least > MOST) return null;
    const ranges = Object.freeze(atom.ranges);
    for (let k = 0; k < repeat.max; k += 1) {
      places.push(Object.freeze({ ranges, optional: k >= repeat.min }));
    }
    at = repeat.end;
  }
  // An item has at least one place (m >= 1), so no places means no item.
  if (places.length === 0) return null;
  return Object.freeze({ places: Object.freeze(places) });
}

/** Marks every position reached by leaving out places that may be left out. One forward pass. */
function skipOptional(places: readonly PatternPlace[], reached: Uint8Array): void {
  for (let i = 0; i < places.length; i += 1) {
    if (reached[i] === 1 && (places[i] as PatternPlace).optional) reached[i + 1] = 1;
  }
}

/**
 * `matchesPattern`, counting into `work.steps` each place and each range it looks at; only tests
 * pass `work`.
 *
 * `reached[i]` says that the characters read so far can end just before place i (i = the number of
 * places: the pattern is at its end). Work per character of the value is bounded by two passes
 * over the places, one of which looks at most once at each range of each place. That is a number
 * of the pattern alone (at most 100 ranges in an item, 64 places for each item), so the whole is
 * linear in the length of the value.
 */
export function matchCounted(
  pattern: CompiledPattern,
  value: string,
  work?: { steps: number },
): boolean {
  const { places } = pattern;
  const longest = places.length;
  // A code point is at most two units of `length`: a longer value is refused at once.
  if (value.length > 2 * longest) return false;
  let reached = new Uint8Array(longest + 1);
  let next = new Uint8Array(longest + 1);
  reached[0] = 1;
  skipOptional(places, reached);
  for (const c of value) {
    const code = point(c);
    next.fill(0);
    let alive = false;
    for (let i = 0; i < longest; i += 1) {
      if (work !== undefined) work.steps += 1;
      if (reached[i] !== 1) continue;
      for (const [from, to] of (places[i] as PatternPlace).ranges) {
        if (work !== undefined) work.steps += 1;
        if (code >= from && code <= to) {
          next[i + 1] = 1;
          alive = true;
          break;
        }
      }
    }
    if (!alive) return false;
    skipOptional(places, next);
    [reached, next] = [next, reached];
  }
  return reached[longest] === 1;
}

/** Whether the whole value fits. The value is already normalised; nothing is changed here. */
export function matchesPattern(pattern: CompiledPattern, value: string): boolean {
  return matchCounted(pattern, value);
}

/** Whether `name` is a check digit a pack may ask for. The arithmetic is not in this package. */
export function isCheckName(name: unknown): name is CheckName {
  return (CHECK_NAMES as readonly unknown[]).includes(name);
}
