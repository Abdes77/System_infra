// The signs of a text that nobody sees, and its phone numbers and mail addresses (TPO9S06a). Every
// function is linear in the length of the text: each scan moves forward only.
import { addressesIn, type Found, mailsIn } from '../finders.ts';

export { mailsIn };

/** Controls (line feed and tab apart), direction signs, the signs of no width, halves and tags. */
const ALWAYS_HIDDEN =
  /^(?:\p{Cc}|\p{Surrogate}|[\u00AD\u200B\u202A-\u202E\u2060\u2066-\u2069\uFEFF]|[\u{E0000}-\u{E007F}])$/u;
const SHOWN_CONTROLS = '\n\t';
/** The joiners and the direction marks: in place beside an emoji or a script that uses them. */
const JOINER = /[\u061C\u200C-\u200F]/u;

const SCRIPTS = [
  'Arabic',
  'Hebrew',
  'Syriac',
  'Thaana',
  'Nko',
  'Devanagari',
  'Bengali',
  'Gurmukhi',
  'Gujarati',
  'Oriya',
  'Tamil',
  'Telugu',
  'Kannada',
  'Malayalam',
  'Sinhala',
  'Meetei_Mayek',
  'Ol_Chiki',
  'Lepcha',
  'Limbu',
  'Chakma',
  'Myanmar',
  'Khmer',
  'Mongolian',
];
const EMOJI_PART =
  /^(?:\p{Extended_Pictographic}|\p{Emoji_Modifier}|\p{Regional_Indicator}|\uFE0F|\u20E3)$/u;
const LETTER_OR_MARK = /^[\p{L}\p{M}]$/u;
const OF_SCRIPT = new RegExp(`^[${SCRIPTS.map((s) => `\\p{scx=${s}}`).join('')}]$`, 'u');
/** A flag of a part of a country: the black flag, 3 to 7 tag letters or digits, the end tag. */
const FLAG = /\u{1F3F4}[\u{E0030}-\u{E0039}\u{E0061}-\u{E007A}]{3,7}\u{E007F}/uy;

/** The code point that ends at `at`, as a text; '' at the start. */
function signBefore(text: string, at: number): string {
  const pair = text.slice(Math.max(0, at - 2), at);
  return pair.length === 2 && (pair.codePointAt(0) as number) > 0xffff ? pair : pair.slice(-1);
}

/** The code point that begins at `at`, as a text; '' at the end. */
function signAt(text: string, at: number): string {
  const code = text.codePointAt(at);
  return code === undefined ? '' : String.fromCodePoint(code);
}

function takesJoiner(sign: string): boolean {
  return EMOJI_PART.test(sign) || (LETTER_OR_MARK.test(sign) && OF_SCRIPT.test(sign));
}

/** The signs that do not show, one range for each. */
export function hiddenSigns(text: string): Found[] {
  const found: Found[] = [];
  let at = 0;
  while (at < text.length) {
    FLAG.lastIndex = at;
    if (FLAG.test(text)) {
      at = FLAG.lastIndex;
      continue;
    }
    const sign = signAt(text, at);
    const to = at + sign.length;
    const hidden = JOINER.test(sign)
      ? !takesJoiner(signBefore(text, at)) && !takesJoiner(signAt(text, to))
      : ALWAYS_HIDDEN.test(sign) && !SHOWN_CONTROLS.includes(sign);
    if (hidden) found.push({ from: at, to });
    at = to;
  }
  return found;
}

const DAY = '(?:0?[1-9]|[12][0-9]|3[01])';
const MONTH = '(?:0?[1-9]|1[0-2])';
const YEAR = '(?:19|20)[0-9]{2}';
const TIME = '(?:[01]?[0-9]|2[0-4])\\.[0-5][0-9]';
/** Not after a digit, also not after a digit and a sign that joins; the same behind. */
const ALONE_BEFORE = '(?<![0-9]|[0-9][./-])';
const ALONE_AFTER = '(?![./-]?[0-9])';
/** Dates, times, spans of time and decimals: no part of them is a phone number. */
const NOT_A_PHONE = new RegExp(
  `${ALONE_BEFORE}(?:${DAY}([./-])${MONTH}\\1${YEAR}|${YEAR}([./-])${MONTH}\\2${DAY}|` +
    `${DAY}([./])${MONTH}\\3[0-9]{2}|${TIME}(?:-${TIME})?|0\\.[0-9]+)${ALONE_AFTER}`,
  'g',
);

/** A run of digits without a sign between. */
interface Group {
  /** Where a number that begins with this group begins: at its `+` or `(`, else at its first digit. */
  from: number;
  to: number;
  /** Digits of the run before this group. */
  before: number;
  digits: number;
  /** A number may begin here, though other digits stand before it. */
  opens: boolean;
  /** A run too long for one number may be told apart here. */
  splits: boolean;
}

const isDigit = (sign: string | undefined) => sign !== undefined && sign >= '0' && sign <= '9';
const SEPARATORS = ' \u00a0.-/()';
const SPACES = ' \u00a0';
const LETTER_OR_DIGIT = /^[\p{L}\p{N}]$/u;
/** A number after one of these and a letter or digit is that of a model or an article (`XJ-0042`). */
const JOINS_NUMBER = '-_/#';

/** Where the digits of a number that begins at `at` begin, or -1. */
function digitsFrom(text: string, at: number): number {
  let k = at;
  if (text[k] === '(') k += 1;
  if (text[k] === '+') k += 1;
  return isDigit(text[k]) ? k : -1;
}

/** The groups of the run whose first digit is at `first`; `masked` ends it. */
function runFrom(text: string, from: number, first: number, masked: Uint8Array): Group[] {
  const groups: Group[] = [];
  let start = from;
  let at = first;
  let before = 0;
  let spaced = false;
  while (true) {
    let to = at;
    while (isDigit(text[to]) && masked[to] === 0) to += 1;
    const digits = to - at;
    const splits = spaced && text[at] === '0';
    // Three digits after a space are a part of an amount (`1 000 000`), unless `-` or `/` follows.
    const opens = splits && (digits !== 3 || text[to] === '-' || text[to] === '/');
    groups.push({ from: start, to, before, digits, opens, splits });
    before += digits;
    let next = to;
    spaced = false;
    while (next < to + 2 && SEPARATORS.includes(text[next] ?? 'x') && masked[next] === 0) {
      spaced ||= SPACES.includes(text[next] as string);
      next += 1;
    }
    if (next === to || !isDigit(text[next]) || masked[next] !== 0) return groups;
    start = text[next - 1] === '(' ? next - 1 : next;
    at = next;
  }
}

/** Whether the groups from `s` up to and without `t` are a number. */
function isNumber(text: string, groups: readonly Group[], s: number, t: number): boolean {
  const first = groups[s] as Group;
  const last = groups[t - 1] as Group;
  const digits = last.before + last.digits - first.before;
  if (LETTER_OR_DIGIT.test(signBefore(text, first.from))) return false;
  const joined = text[first.from - 1];
  if (
    joined !== undefined &&
    JOINS_NUMBER.includes(joined) &&
    LETTER_OR_DIGIT.test(signBefore(text, first.from - 1))
  ) {
    return false;
  }
  if (LETTER_OR_DIGIT.test(signAt(text, last.to))) return false;
  const head = text.slice(first.from, first.from + 2);
  if (/^\(?[+0]/.test(head)) return digits >= 6 && digits <= 15;
  return (
    t - s === 3 && first.digits === 3 && (groups[s + 1] as Group).digits === 3 && last.digits === 4
  );
}

/** The phone numbers of one run; two that stand side by side are told apart at a `0`. */
function numbersOf(text: string, groups: readonly Group[], found: Found[]): void {
  let end = groups.length;
  const last = groups[end - 1] as Group;
  // `… 45 678 5pcs`: the last digits belong to the word behind them.
  if (end > 1 && LETTER_OR_DIGIT.test(signAt(text, last.to))) {
    if (SPACES.includes(text[(groups[end - 2] as Group).to] ?? 'x')) end -= 1;
  }
  const digitsTo = (s: number, t: number) =>
    (groups[t - 1] as Group).before + (groups[t - 1] as Group).digits - (groups[s] as Group).before;
  let s = 0;
  while (s < end) {
    let t = end;
    if (digitsTo(s, end) > 15) {
      // The next place a number may begin, so that this one has 6 to 15 digits.
      let k = s + 1;
      while (
        k < end &&
        digitsTo(s, k) <= 15 &&
        !((groups[k] as Group).splits && digitsTo(s, k) >= 6)
      )
        k += 1;
      if (k < end && digitsTo(s, k) <= 15) t = k;
    }
    if (isNumber(text, groups, s, t)) {
      found.push({ from: (groups[s] as Group).from, to: (groups[t - 1] as Group).to });
      s = t;
      continue;
    }
    s += 1;
    while (s < end && !(groups[s] as Group).opens) s += 1;
  }
}

/** Phone numbers (definition 6 of autobuild/steps/TPO9-DEFINITIONS.md). */
export function phonesIn(text: string): Found[] {
  const masked = new Uint8Array(text.length);
  for (const { from, to } of addressesIn(text)) masked.fill(1, from, to);
  for (const { from, to } of mailsIn(text)) masked.fill(1, from, to);
  for (const match of text.matchAll(NOT_A_PHONE)) {
    masked.fill(1, match.index, match.index + match[0].length);
  }
  const found: Found[] = [];
  let at = 0;
  while (at < text.length) {
    const first = masked[at] === 0 ? digitsFrom(text, at) : -1;
    if (first < 0 || masked[first] !== 0) {
      at += 1;
      continue;
    }
    const groups = runFrom(text, at, first, masked);
    numbersOf(text, groups, found);
    at = (groups[groups.length - 1] as Group).to;
  }
  return found;
}
