// What the model answers about a document, and its check (TIMPU2, Q40.433 and Q40.434): the two
// strict schemas sent as structured output, and the lookup of every value, word for word, in the
// lines the model cites. A cell is never the model's text but the document's own characters. Pure:
// no clock, no chance, nothing thrown or logged of what was answered.
import { isCurrency } from '@erp/money';
import { z } from 'zod';
import { neutral } from '../../knowledge/model.ts';
import { cutName, findName, joinSpaces } from './names.ts';
import { TAGS } from './request.ts';
import {
  type ExtractedRow,
  type ExtractTable,
  type Layout,
  LIMITS,
  type LinePiece,
  type NoticeCode,
  type Notices,
  type OpeningAnswer,
  type PieceAnswer,
  type Place,
  type ShownLine,
} from './types.ts';

// Every field required, `null` for "not there"; no size, length or pattern: the provider refuses
// them in a schema, and the sizes are checked here.
export const openingSchema = z.object({
  tables: z.array(z.object({ name: z.string(), columns: z.array(z.string()) })),
  layout: z.enum(['table', 'list', 'cards', 'none']),
  turn: z.literal([0, 90, 180, 270]),
}) satisfies z.ZodType<OpeningAnswer>;

export const pieceSchema = z.object({
  tables: z.array(
    z.object({
      table: z.string(),
      columns: z.array(z.string()),
      rows: z.array(
        z.object({ lines: z.array(z.number()), cells: z.array(z.string().nullable()) }),
      ),
    }),
  ),
}) satisfies z.ZodType<PieceAnswer>;

/** Characters no stored text may hold: half a surrogate pair and NUL. */
const UNSTORABLE = /[\p{Surrogate}\0]/gu;
/** As it is kept: also without the tag characters, which nobody sees in the row but the next machine
 * that reads the record does. Also for values read from a picture (picture-answer.ts). */
export const stored = (text: string): string =>
  text.replace(TAGS, '').replace(UNSTORABLE, '\uFFFD');

// ---------- the lines, prepared once ----------

/** A line with every run of spaces as one space. */
interface Collapsed {
  sent: string;
  norm: string;
  /** For each character of `norm` its position in `sent`; null when the two are the same. */
  map: Int32Array | null;
  /** `norm` without the spaces at its ends, and where it starts in `norm`. */
  core: string;
  lead: number;
}

/** A number grouped by single spaces, a fraction as its last group (`5 ½`): where its groups stand
 * in `sent`. */
interface Grouped {
  starts: number[];
  ends: number[];
  /** The groups as numbers of their own; the last one with its decimals. */
  numbers: string[];
}

interface Prepared extends Collapsed {
  runs: Grouped[] | null;
  ways: Way[] | null;
  /**
   * What the edges of a match say at each position of `sent`, 0 while not yet asked. It hangs on
   * the line alone, so a place that many values hit is judged once.
   */
  opens: Uint8Array;
  closes: Uint8Array;
  /** By value the starts of its matches with no refused edge: many rows hold the same value. */
  starts: Map<string, readonly number[]>;
}

const NEEDS_COLLAPSE = /\s\s|[^\S ]/;
const SPACE = /\s/;

function collapse(sent: string): Collapsed {
  let norm = sent;
  let map: Int32Array | null = null;
  if (NEEDS_COLLAPSE.test(sent)) {
    const at = new Int32Array(sent.length);
    let out = '';
    let copied = 0;
    let length = 0;
    let spaced = false;
    for (let i = 0; i < sent.length; i++) {
      const space = SPACE.test(sent[i] as string);
      if (space) {
        out += sent.slice(copied, i);
        copied = i + 1;
        if (!spaced) {
          out += ' ';
          at[length++] = i;
        }
      } else {
        at[length++] = i;
      }
      spaced = space;
    }
    norm = out + sent.slice(copied);
    map = at.subarray(0, length);
  }
  const lead = norm.startsWith(' ') ? 1 : 0;
  const core = norm.slice(lead, norm.endsWith(' ') ? norm.length - 1 : norm.length);
  return { sent, norm, map, core, lead };
}

/** Lower case that moves no position: a character whose lower case is longer stays. */
function fold(text: string): string {
  let out = '';
  for (const char of text) {
    const low = char.toLowerCase();
    out += low.length === char.length ? low : char;
  }
  return out;
}

const exact = new WeakMap<ShownLine, Prepared>();
const folded = new WeakMap<ShownLine, Prepared>();

function prepare(line: ShownLine, anyCase: boolean): Prepared {
  const cache = anyCase ? folded : exact;
  const known = cache.get(line);
  if (known && known.sent === line.sent) return known;
  const base = collapse(line.sent);
  const made: Prepared = {
    ...base,
    ...(anyCase ? { norm: fold(base.norm), core: fold(base.core) } : {}),
    runs: null,
    ways: null,
    opens: new Uint8Array(line.sent.length + 1),
    closes: new Uint8Array(line.sent.length + 1),
    starts: new Map(),
  };
  cache.set(line, made);
  return made;
}

/** Signs nobody sees, such as a zero-width space, a direction mark, a variation selector or a filler:
 * `1<zero width>250` reads `1250`, so what stands beside a match is the nearest character that
 * shows. */
const UNSEEN = '[\\p{Cf}\\p{Default_Ignorable_Code_Point}]';
/** One space of any width: `1 250` is the same number with a figure space or an empty braille cell. */
const BLANK = '[\\p{Zs}\\u2800]';
const GAP = `${UNSEEN}*${BLANK}${UNSEEN}*`;
/** What stands inside a number: also the Arabic decimal and thousands separators, the raised dot,
 * the full-width and small signs, the other apostrophes and the prime, and the low quote and the dot
 * leader, which look like a comma and a point. */
const SEPARATOR = `[.,'’‘\\u2032\\u201A\\u201B\\u2024\\uFE50\\uFE52\\uFF07\\u066B\\u066C\\u00B7\\uFF0E\\uFF0C\\u02BC\\u00B4\\u0060]`;
const FRACTIONS = '[\\u00BC-\\u00BE\\u2150-\\u215E]';
const GROUPED = new RegExp(
  `(?<!\\p{Nd}|\\p{Nd}${SEPARATOR})(?:\\p{Nd}{1,3}(?:${GAP}\\p{Nd}{3}(?!\\p{Nd}))+(?:${GAP}${FRACTIONS})?|\\p{Nd}+${GAP}${FRACTIONS})`,
  'gu',
);
const GROUPS = new RegExp(`\\p{Nd}+|${FRACTIONS}`, 'gu');
const DECIMALS = new RegExp(`(?:${SEPARATOR}\\p{Nd}+)*`, 'uy');
const NUMBER = new RegExp(
  `\\p{Nd}{1,3}(?:${GAP}\\p{Nd}{3}(?!\\p{Nd}))+(?:${SEPARATOR}\\p{Nd}+)*|\\p{Nd}+(?:${SEPARATOR}\\p{Nd}+)*|${FRACTIONS}`,
  'gu',
);

function groupedNumbers(line: Prepared): Grouped[] {
  if (line.runs) return line.runs;
  const runs: Grouped[] = [];
  for (const match of line.sent.matchAll(GROUPED)) {
    const run: Grouped = { starts: [], ends: [], numbers: [] };
    for (const { 0: group, index } of match[0].matchAll(GROUPS)) {
      const at = match.index + index;
      run.starts.push(at);
      run.ends.push(at + group.length);
      run.numbers.push(group);
    }
    DECIMALS.lastIndex = run.ends.at(-1) as number;
    run.numbers[run.numbers.length - 1] += DECIMALS.exec(line.sent)?.[0] ?? '';
    runs.push(run);
  }
  line.runs = runs;
  return runs;
}

/** The first index of `values` (ascending) for which `past` holds; their length when none. */
function firstPast<T>(values: readonly T[], past: (value: T) => boolean): number {
  let low = 0;
  let high = values.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (past(values[middle] as T)) high = middle;
    else low = middle + 1;
  }
  return low;
}

// ---------- the rules at the edges of a match ----------

const ANY_DIGIT = /^\p{Nd}$/u;
const ANY_WORD = /^[\p{L}\p{M}]$/u;
const WORD_OR_DIGIT = /^[\p{L}\p{M}\p{Nd}]$/u;
const SPACELESS = /^[\p{scx=Han}\p{scx=Hira}\p{scx=Kana}\p{scx=Thai}]$/u;
/** Every plus and minus, also the other hyphens, the full-width, small and raised ones. */
const SIGN = /^[-−–+±\u2010-\u2012\uFE62\uFE63\uFF0B\uFF0D\u207A\u207B]$/u;
const MINUS = /^[-−–]$/u;
const CURRENCY = /^\p{Sc}$/u;
const FRACTION = new RegExp(`^${FRACTIONS}$`, 'u');
const SPACE_SIGN = new RegExp(`^${BLANK}$`, 'u');
const UNSEEN_SIGN = new RegExp(`^${UNSEEN}$`, 'u');
const FORMAT_SIGN = /^\p{Cf}$/u;
/** A mark on the character before it, such as a stroke through a digit. */
const MARK = /^[\p{Mn}\p{Mc}]$/u;
/** The end of a number with decimals, in its last characters. */
const DECIMALS_END = new RegExp(`\\p{Nd}${SEPARATOR}\\p{Nd}{1,2}$`, 'u');
/** What stands before the number of an amount: a sign (also `US$`), an ISO code or the `kr` of the
 * Nordic countries, as the core reads them. */
const CURRENCY_MARK = '(?:\\p{Lu}{0,2}\\p{Sc}|(?<code>[A-Z]{3})|[Kk][Rr]\\.?)';
/** Any number of spaces: the search takes `kr  5` for `kr 5`. */
const MAY_GAP = `(?:${UNSEEN}|${BLANK})*`;
/** The currency at the start of an amount: `kr` of `kr 5`. */
const MARK_AHEAD = new RegExp(`${CURRENCY_MARK}${MAY_GAP}\\p{Nd}`, 'uy');
/** The currency at the end of what stands before a number. */
const MARK_BEHIND = new RegExp(`(?<![\\p{L}\\p{M}])${CURRENCY_MARK}$`, 'u');
/** The most characters of a currency, and one before it. */
const MARK_CHARS = 5;
/** Nothing but a number, its currency before it or left out. */
const ONLY_AMOUNT = new RegExp(
  `^(?:${CURRENCY_MARK}${MAY_GAP})?\\p{Nd}+(?:(?:${GAP}|${SEPARATOR})\\p{Nd}+)*$`,
  'u',
);
const NUMBER_SEPARATOR = new RegExp(`^${SEPARATOR}$`, 'u');
const WITH_DECIMALS = new RegExp(
  // `$` before the look-behind: the other way round a long row of digits takes square time.
  `^\\p{Nd}+(?:(?:${GAP}|${SEPARATOR})\\p{Nd}+)*$(?<=[.,\\u066B\\u00B7\\uFF0E\\uFF0C]\\p{Nd}+)`,
  'u',
);

// Plain ASCII is answered without a pattern: a long line can hold thousands of places to refuse.
function isDigit(char: string): boolean {
  const code = char.charCodeAt(0);
  return code < 128 ? code >= 48 && code <= 57 : ANY_DIGIT.test(char);
}

function isWord(char: string): boolean {
  const code = char.charCodeAt(0);
  if (code >= 128) return ANY_WORD.test(char);
  const low = code | 32;
  return low >= 97 && low <= 122;
}

/** The code point starting at `at`, or ''. */
function charAt(text: string, at: number): string {
  const code = text.codePointAt(at);
  if (code === undefined) return '';
  return code > 0xffff ? String.fromCodePoint(code) : (text[at] as string);
}

/** The code point ending before `at`, or ''. */
function charBefore(text: string, at: number): string {
  if (at <= 0) return '';
  const pair = at > 1 ? (text.codePointAt(at - 2) as number) : 0;
  return pair > 0xffff ? String.fromCodePoint(pair) : (text[at - 1] as string);
}

/** A character that shows, and where it starts and ends; '' at the end of the line. */
interface Seen {
  char: string;
  start: number;
  end: number;
}

const isUnseen = (char: string): boolean => char > '\u007F' && UNSEEN_SIGN.test(char);

/** The nearest character that shows and ends at or before `at`. */
function seenBefore(text: string, at: number): Seen {
  let end = at;
  let char = charBefore(text, end);
  while (isUnseen(char)) {
    end -= char.length;
    char = charBefore(text, end);
  }
  return { char, start: end - char.length, end };
}

/** The nearest character that shows and starts at or after `at`. */
function seenAfter(text: string, at: number): Seen {
  let start = at;
  let char = charAt(text, start);
  while (isUnseen(char)) {
    start += char.length;
    char = charAt(text, start);
  }
  return { char, start, end: start + char.length };
}

const isMark = (char: string): boolean => char > '\u007F' && MARK.test(char);

/** As `seenBefore`, past the marks: `1<stroke>250` has a digit before the `2`. */
function bearerBefore(text: string, at: number): Seen {
  let seen = seenBefore(text, at);
  while (isMark(seen.char)) seen = seenBefore(text, seen.start);
  return seen;
}

/** As `seenAfter`, past the marks on the character before. */
function bearerAfter(text: string, at: number): Seen {
  let seen = seenAfter(text, at);
  while (isMark(seen.char)) seen = seenAfter(text, seen.end);
  return seen;
}

/** `text` without format signs at its ends, '' when nothing of it shows. A variation selector stays:
 * it is a part of its character. */
function trimUnseen(text: string): string {
  if (seenAfter(text, 0).char === '') return '';
  let from = 0;
  let to = text.length;
  for (let char = charAt(text, from); FORMAT_SIGN.test(char); char = charAt(text, from)) {
    from += char.length;
  }
  for (let char = charBefore(text, to); FORMAT_SIGN.test(char); char = charBefore(text, to)) {
    to -= char.length;
  }
  return text.slice(from, to).trim();
}

const inWord = (edge: string, beside: string): boolean =>
  isWord(edge) && isWord(beside) && !SPACELESS.test(edge) && !SPACELESS.test(beside);

// The answers at an edge of a match.
const REFUSED = 1;
const WHOLE = 2;
/** Groups of the same number stand outside: whole only when the row's other cells hold them. */
const IN_GROUP = 3;
/** A digit with a bracket outside. */
const BRACKET = 4;
/** An amount with a bracket before its currency. */
const AMOUNT_BRACKET = 5;

/** The groups of the number that stand before `from`, where a digit is: `count` of `run`. */
function groupsBefore(line: Prepared, from: number): { run: Grouped | null; count: number } {
  const runs = groupedNumbers(line);
  const run = runs[firstPast(runs, (r) => (r.ends.at(-1) as number) > from)];
  if (!run || (run.starts[0] as number) > from) return { run: null, count: 0 };
  return { run, count: firstPast(run.ends, (end) => end > from) };
}

/** The groups of the number that stand after `to`, before which a digit is: of `run` from `next`
 * on, `count` of them. */
function groupsAfter(
  line: Prepared,
  to: number,
): { run: Grouped | null; next: number; count: number } {
  const runs = groupedNumbers(line);
  const run = runs[firstPast(runs, (r) => (r.ends.at(-1) as number) >= to)];
  if (!run || (run.starts[0] as number) >= to) return { run: null, next: 0, count: 0 };
  const next = firstPast(run.starts, (start) => start >= to);
  return { run, next, count: run.starts.length - next };
}

/** Whether a plus or minus of its own ends at `at`; in `9-17` and `F-201` it is a hyphen. */
function signBefore(text: string, at: number): boolean {
  const sign = seenBefore(text, at);
  return SIGN.test(sign.char) && !WORD_OR_DIGIT.test(seenBefore(text, sign.start).char);
}

/** As `signBefore`, also over a space. A hyphen and a space can be the sign of a list; the minus of
 * mathematics cannot. */
function signedAt(text: string, at: number): boolean {
  if (signBefore(text, at)) return true;
  const space = seenBefore(text, at);
  return (
    SPACE_SIGN.test(space.char) &&
    seenBefore(text, space.start).char === '−' &&
    signBefore(text, space.start)
  );
}

const isMarkOf = (match: RegExpExecArray | null): match is RegExpExecArray =>
  match !== null && (match.groups?.code === undefined || isCurrency(match.groups.code));

/** Whether the currency of an amount starts at `at`, its number behind it. */
function amountStarts(text: string, at: number): boolean {
  MARK_AHEAD.lastIndex = at;
  return isMarkOf(MARK_AHEAD.exec(text));
}

/** Where the currency that ends at `end` starts, or null when there is none. */
function markStart(text: string, end: number): number | null {
  const match = MARK_BEHIND.exec(text.slice(Math.max(0, end - MARK_CHARS), end));
  return isMarkOf(match) ? end - match[0].length : null;
}

/** Where the currency before the number at `at` starts, or null when there is none. */
function amountStart(text: string, at: number): number | null {
  let beside = seenBefore(text, at);
  while (SPACE_SIGN.test(beside.char)) beside = seenBefore(text, beside.start);
  return markStart(text, beside.end);
}

function judgeOpening(line: Prepared, from: number): number {
  const { sent } = line;
  const { char: opening, start: shows } = seenAfter(sent, from);
  if (inWord(opening, seenBefore(sent, from).char)) return REFUSED;
  if (!isDigit(opening)) {
    // `£5` of `-£5`, `$5` of `-US$5`, `kr 5` of `-kr 5` and `½` of `1½` are parts too.
    const isSign = CURRENCY.test(opening);
    if (isSign || (isWord(opening) && amountStarts(sent, shows))) {
      const mark = (isSign ? markStart(sent, shows + opening.length) : null) ?? from;
      if (signedAt(sent, mark)) return REFUSED;
      return seenBefore(sent, mark).char === '(' ? AMOUNT_BRACKET : WHOLE;
    }
    if (!FRACTION.test(opening)) return WHOLE;
    if (isDigit(seenBefore(sent, from).char)) return REFUSED;
    return groupsBefore(line, from).count > 0 ? IN_GROUP : WHOLE;
  }
  const { char: left, start } = bearerBefore(sent, from);
  if (isDigit(left)) return REFUSED;
  if (NUMBER_SEPARATOR.test(left) && isDigit(seenBefore(sent, start).char)) return REFUSED;
  if (signedAt(sent, from)) return REFUSED;
  if (left === '(') return BRACKET;
  const amount = amountStart(sent, from);
  if (amount !== null) {
    if (signedAt(sent, amount)) return REFUSED;
    if (seenBefore(sent, amount).char === '(') return AMOUNT_BRACKET;
  }
  return groupsBefore(line, from).count > 0 ? IN_GROUP : WHOLE;
}

/** Whether the number with decimals that ends at `to` has its minus behind it, as in `5.00-`. */
function minusBehind(text: string, to: number, right: Seen): boolean {
  if (!MINUS.test(right.char) || !DECIMALS_END.test(text.slice(Math.max(0, to - 8), to))) {
    return false;
  }
  const next = seenAfter(text, right.end);
  if (WORD_OR_DIGIT.test(next.char)) return false;
  return !(SPACE_SIGN.test(next.char) && isDigit(seenAfter(text, next.end).char));
}

function judgeClosing(line: Prepared, to: number): number {
  const { sent } = line;
  const { char: closing, end } = seenBefore(sent, to);
  if (inWord(closing, seenAfter(sent, to).char)) return REFUSED;
  if (!isDigit(closing)) return WHOLE;
  // A digit that is struck through is not the digit.
  if (isMark(seenAfter(sent, to).char)) return REFUSED;
  const right = bearerAfter(sent, to);
  if (isDigit(right.char) || FRACTION.test(right.char)) return REFUSED;
  if (NUMBER_SEPARATOR.test(right.char) && isDigit(seenAfter(sent, right.end).char)) return REFUSED;
  if (minusBehind(sent, end, right)) return REFUSED;
  if (right.char === ')') return BRACKET;
  return groupsAfter(line, to).count > 0 ? IN_GROUP : WHOLE;
}

function openingAt(line: Prepared, from: number): number {
  const known = line.opens[from] as number;
  if (known !== 0) return known;
  const made = judgeOpening(line, from);
  line.opens[from] = made;
  return made;
}

function closingAt(line: Prepared, to: number): number {
  const known = line.closes[to] as number;
  if (known !== 0) return known;
  const made = judgeClosing(line, to);
  line.closes[to] = made;
  return made;
}

/** The numbers of the other cells of the row, each as often as it stands there, and how many. */
type Others = () => { counts: Map<string, number>; total: number };

function numbersOf(others: readonly string[]): Others {
  let found: ReturnType<Others> | undefined;
  return () => {
    if (!found) {
      found = { counts: new Map(), total: 0 };
      for (const cell of others) {
        for (const [number] of cell.matchAll(NUMBER)) {
          found.counts.set(number, (found.counts.get(number) ?? 0) + 1);
          found.total += 1;
        }
      }
    }
    return found;
  };
}

/** Characters of one line, `at` its index in the lines given. */
interface Span {
  at: number;
  from: number;
  to: number;
}
/** One edge of a match: a position in the sent text of a line. */
interface Edge {
  line: Prepared;
  at: number;
  position: number;
}

/**
 * Null when the match is inside a longer word or is a part of a number. Else the groups of the same
 * number outside the match: the numbers of the row's other cells hold them, and the caller sees to
 * it that those cells stand there.
 */
function groupsOutside(first: Edge, last: Edge, others: Others): Span[] | null {
  const opening = openingAt(first.line, first.position);
  if (opening === REFUSED) return null;
  const closing = closingAt(last.line, last.position);
  if (closing === REFUSED) return null;
  // Brackets around exactly a number with decimals, or exactly an amount, are a minus.
  if (
    (opening === BRACKET || opening === AMOUNT_BRACKET) &&
    closing === BRACKET &&
    first.at === last.at
  ) {
    const { sent } = first.line;
    const inside = sent.slice(
      seenAfter(sent, first.position).start,
      seenBefore(sent, last.position).end,
    );
    return (opening === BRACKET ? WITH_DECIMALS : ONLY_AMOUNT).test(inside) ? null : [];
  }
  if (opening !== IN_GROUP && closing !== IN_GROUP) return [];

  const { counts, total } = others();
  if (total === 0) return null;
  const rest: { number: string; span: Span }[] = [];
  const add = (run: Grouped, group: number, at: number): void => {
    const span = { at, from: run.starts[group] as number, to: run.ends[group] as number };
    rest.push({ number: run.numbers[group] as string, span });
  };
  // More groups than the row has numbers: refused without reading them all.
  if (opening === IN_GROUP) {
    const { run, count } = groupsBefore(first.line, first.position);
    if (count > total) return null;
    for (let i = 0; i < count; i++) add(run as Grouped, i, first.at);
  }
  if (closing === IN_GROUP) {
    const { run, next, count } = groupsAfter(last.line, last.position);
    if (count > total) return null;
    for (let i = next; i < next + count; i++) add(run as Grouped, i, last.at);
  }
  if (rest.some(({ number }) => !counts.has(number))) return null;
  const held = new Map(counts);
  for (const { number } of rest) {
    const left = held.get(number) as number;
    if (left === 0) return null;
    held.set(number, left - 1);
  }
  return rest.map(({ span }) => span);
}

const ADDRESS_SIGN = /^[._%+-]$/;

/** Whether an address in a match goes on outside it: `anna@firma.se` of `x.anna@firma.se.example`. */
function cutsAddress(value: string, first: Edge, last: Edge): boolean {
  const firstEnd = value.indexOf(' ');
  if ((firstEnd < 0 ? value : value.slice(0, firstEnd)).includes('@')) {
    const left = seenBefore(first.line.sent, first.position);
    if (isDigit(left.char)) return true;
    const beyond = seenBefore(first.line.sent, left.start).char;
    if (ADDRESS_SIGN.test(left.char) && WORD_OR_DIGIT.test(beyond)) return true;
  }
  if (!value.slice(value.lastIndexOf(' ') + 1).includes('@')) return false;
  const right = seenAfter(last.line.sent, last.position);
  if (isDigit(right.char)) return true;
  const beyond = seenAfter(last.line.sent, right.end).char;
  return ADDRESS_SIGN.test(right.char) && WORD_OR_DIGIT.test(beyond);
}

// ---------- the search ----------

/** The value as it is searched: the failure table of Knuth, Morris and Pratt, so no square time. */
interface Needle {
  text: string;
  codes: Uint16Array;
  back: Int32Array;
}

/** A value looked for, and the spaces in it where no line may end. */
interface Wanted extends Needle {
  unbroken: ReadonlySet<number>;
}

function needle(text: string): Needle {
  const codes = new Uint16Array(text.length);
  for (let i = 0; i < text.length; i++) codes[i] = text.charCodeAt(i);
  const back = new Int32Array(text.length);
  let k = 0;
  for (let i = 1; i < text.length; i++) {
    while (k > 0 && codes[i] !== codes[k]) k = back[k - 1] as number;
    if (codes[i] === codes[k]) k += 1;
    back[i] = k;
  }
  return { text, codes, back };
}

/** The starts of every occurrence in `text`, ascending. */
function occurrences(value: Needle, text: string): number[] {
  const { codes, back } = value;
  const m = codes.length;
  const starts: number[] = [];
  let k = 0;
  for (let i = 0; i < text.length; i++) {
    if (k === 0) {
      i = text.indexOf(value.text[0] as string, i);
      if (i < 0) break;
    }
    const code = text.charCodeAt(i);
    while (k > 0 && code !== codes[k]) k = back[k - 1] as number;
    if (code === codes[k]) k += 1;
    if (k === m) {
      starts.push(i - m + 1);
      k = back[k - 1] as number;
    }
  }
  return starts;
}

/** The lengths of every end of `text` that begins the value and is shorter than it. */
function beginnings(value: Needle, text: string): number[] {
  const { codes, back } = value;
  let k = 0;
  for (let i = Math.max(0, text.length - codes.length + 1); i < text.length; i++) {
    const code = text.charCodeAt(i);
    while (k > 0 && code !== codes[k]) k = back[k - 1] as number;
    if (code === codes[k]) k += 1;
  }
  const lengths: number[] = [];
  for (; k > 0; k = back[k - 1] as number) lengths.push(k);
  return lengths;
}

/** The lengths of every end of the value, shorter than it, that begins `text`. */
function endings(value: Needle, text: string): Set<number> {
  const { codes, back } = needle(text.slice(0, value.codes.length - 1));
  let k = 0;
  for (let i = value.codes.length - codes.length; i < value.codes.length; i++) {
    const code = value.codes[i];
    while (k > 0 && code !== codes[k]) k = back[k - 1] as number;
    if (code === codes[k]) k += 1;
  }
  const lengths = new Set<number>();
  for (; k > 0; k = back[k - 1] as number) lengths.add(k);
  return lengths;
}

const LINE_END_HYPHEN = /[\p{L}\p{M}\p{Nd}][-‐\u00AD]$/u;

/** How a line goes over into the next: the characters it loses and what stands between. */
interface Joint {
  drop: 0 | 1;
  join: ' ' | '';
}

/** A joint with what the line gives to the value before it. */
interface Way extends Joint {
  body: string;
}

/** The ways this line may go on; with a hyphen at its end also with or without the hyphen. */
function waysOn(line: Prepared): Way[] {
  if (line.ways) return line.ways;
  const { core } = line;
  const ways: Way[] = [{ body: core, drop: 0, join: ' ' }];
  if (LINE_END_HYPHEN.test(core)) {
    ways.push({ body: core, drop: 0, join: '' }, { body: core.slice(0, -1), drop: 1, join: '' });
  }
  line.ways = ways;
  return ways;
}

/**
 * Whether the value may go on at `used` over this way. A hyphen between two digits is a range, a
 * date or a code and no hyphenation: without it `5-` and `10` would be a number the document does
 * not have. A soft hyphen is no character of the number.
 */
function goesOn(value: Wanted, used: number, line: Prepared, { drop, join }: Joint): boolean {
  if (!value.text.startsWith(join, used - join.length)) return false;
  if (join === ' ' && value.unbroken.has(used - 1)) return false;
  return (
    drop === 0 ||
    line.core.endsWith('\u00AD') ||
    !isDigit(bearerBefore(value.text, used).char) ||
    !isDigit(seenAfter(value.text, used).char)
  );
}

/** An amount starts within the first characters of its value: `kr 1 250`. */
const AMOUNT_STARTS = 5;

/**
 * The spaces inside an amount such as `1 250 kr`. No line ends there: `Burger 1` and `250 g` would
 * make a number the document does not have. A phone number, from `0` or `+` on, may go on.
 */
function spacesInAmount(value: string): ReadonlySet<number> {
  const spaces = new Set<number>();
  if (!value.includes(' ')) return spaces;
  for (const { 0: amount, index } of value.matchAll(GROUPED)) {
    if (index > AMOUNT_STARTS) break;
    if (amount.startsWith('0') || value[index - 1] === '+') continue;
    for (let i = 0; i < amount.length; i++) if (amount[i] === ' ') spaces.add(index + i);
  }
  return spaces;
}

/** Where in `text` a part shorter than it stands. */
const standsAt = (part: string, text: string): Set<number> =>
  new Set(part === '' || part.length >= text.length ? [] : occurrences(needle(part), text));

/** A match over line ends: `start` in the norm of its first line, `end` in that of its last. */
interface Over {
  start: number;
  /** The index of the last line. */
  last: number;
  end: number;
  /** One for each line but the last, as the value has the parts joined. */
  joints: Joint[];
}

/** The matches that start in line `at` and go on into the lines that follow it. */
function overLineEnds(
  value: Wanted,
  lines: readonly Prepared[],
  at: number,
  follows: (index: number) => boolean,
): Over[] {
  if (!follows(at)) return [];
  const found: Over[] = [];
  const first = lines[at] as Prepared;
  const m = value.text.length;
  // By the number of characters of the value used so far.
  let open = new Map<number, Pick<Over, 'start' | 'joints'>>();
  for (const { body, drop, join } of waysOn(first)) {
    for (const length of beginnings(value, body)) {
      const used = length + join.length;
      if (used >= m || open.has(used) || !goesOn(value, used, first, { drop, join })) continue;
      const start = first.lead + body.length - length;
      open.set(used, { start, joints: [{ drop, join }] });
    }
  }
  for (let next = at + 1; open.size > 0 && next < lines.length; next++) {
    const line = lines[next] as Prepared;
    const ends = endings(value, line.core);
    for (const [used, state] of open) {
      if (ends.has(m - used)) found.push({ ...state, last: next, end: line.lead + m - used });
    }
    const after = new Map<number, Pick<Over, 'start' | 'joints'>>();
    const ways = follows(next)
      ? waysOn(line).map((way) => ({ ...way, starts: standsAt(way.body, value.text) }))
      : [];
    for (const [used, state] of open) {
      for (const { body, drop, join, starts } of ways) {
        const length = used + body.length;
        const reached = length + join.length;
        if (!starts.has(used) || reached >= m || after.has(reached)) continue;
        if (!goesOn(value, reached, line, { drop, join })) continue;
        after.set(reached, { start: state.start, joints: [...state.joints, { drop, join }] });
      }
    }
    open = after;
  }
  return found.sort((a, b) => a.start - b.start);
}

interface Found {
  text: string;
  place: Place;
  /** All its characters, not only those of the first line. */
  key: string;
  spans: Span[];
  /** Groups of the same number beside it, which other cells of the row must stand on. */
  beside: Span[];
}

const sentStart = (line: Prepared, at: number): number =>
  line.map ? (line.map[at] as number) : at;
const sentEnd = (line: Prepared, end: number): number =>
  line.map ? (line.map[end - 1] as number) + 1 : end;

/** Where the part of a value that goes on in the next line ends in this one. */
const partEnd = (line: Prepared, drop: 0 | 1): number =>
  sentEnd(line, line.lead + line.core.length - drop);

/** The starts of the value in the norm of a line, but for those with a refused edge. */
function startsOf(line: Prepared, value: Needle): readonly number[] {
  const known = line.starts.get(value.text);
  if (known) return known;
  const made = occurrences(value, line.norm).filter(
    (start) =>
      openingAt(line, sentStart(line, start)) !== REFUSED &&
      closingAt(line, sentEnd(line, start + value.text.length)) !== REFUSED,
  );
  line.starts.set(value.text, made);
  return made;
}

/** The characters of a match, line by line: from `from` in line `at` to `to` in line `last`. */
function spansOf(
  prepared: readonly Prepared[],
  at: number,
  from: number,
  last: number,
  to: number,
): Span[] {
  const spans: Span[] = [];
  for (let i = at; i <= last; i++) {
    const { length } = (prepared[i] as Prepared).sent;
    spans.push({ at: i, from: i === at ? from : 0, to: i === last ? to : length });
  }
  return spans;
}

/** The original characters of a line from `from` to `to`. */
const original = (line: ShownLine, from: number, to: number): string =>
  stored(line.text.slice(from, to));

/** The cell of a match over line ends: its parts, joined as the value has them. */
function cellOver(
  across: Over,
  at: number,
  lines: readonly ShownLine[],
  prepared: readonly Prepared[],
): string {
  let text = '';
  for (const [part, { drop, join }] of across.joints.entries()) {
    const line = prepared[at + part] as Prepared;
    const start = sentStart(line, part === 0 ? across.start : line.lead);
    text += original(lines[at + part] as ShownLine, start, partEnd(line, drop)) + join;
  }
  const tail = prepared[across.last] as Prepared;
  const from = sentStart(tail, tail.lead);
  return text + original(lines[across.last] as ShownLine, from, sentEnd(tail, across.end));
}

const overlaps = (a: Place, b: Place): boolean =>
  a.line === b.line && (a.from ?? 0) < (b.to ?? 0) && (b.from ?? 0) < (a.to ?? 0);

/**
 * The value in the lines; `follows(i)` says whether line `i + 1` goes on where line `i` ends. Of
 * several places the first that no other cell of the row holds, else the first.
 */
function lookUp(
  value: string,
  lines: readonly ShownLine[],
  follows: (index: number) => boolean,
  row: { others: readonly string[]; taken: readonly Place[] },
  anyCase = false,
): Found | null {
  const collapsed = trimUnseen(joinSpaces(neutral(value)));
  if (collapsed === '') return null;
  const wanted: Wanted = {
    ...needle(anyCase ? fold(collapsed) : collapsed),
    unbroken: spacesInAmount(collapsed),
  };
  const isAddress = collapsed.includes('@');
  const others = numbersOf(row.others);
  const prepared = lines.map((line) => prepare(line, anyCase));
  let first: Found | null = null;

  for (let at = 0; at < lines.length; at++) {
    const line = lines[at] as ShownLine;
    const head = prepared[at] as Prepared;
    const over = overLineEnds(wanted, prepared, at, follows);
    const single = startsOf(head, wanted);
    let next = 0;
    let here = 0;
    while (here < single.length || next < over.length) {
      const start = single[here];
      let across = over[next];
      let from: number;
      let to: number;
      let cut: number;
      let last = at;
      if (across && (start === undefined || across.start < start)) {
        next += 1;
        last = across.last;
        from = sentStart(head, across.start);
        to = sentEnd(prepared[last] as Prepared, across.end);
        cut = partEnd(head, (across.joints[0] as Joint).drop);
      } else {
        here += 1;
        across = undefined;
        from = sentStart(head, start as number);
        to = sentEnd(head, (start as number) + wanted.text.length);
        cut = to;
      }
      const opens = { line: head, at, position: from };
      const closes = { line: prepared[last] as Prepared, at: last, position: to };
      const beside = groupsOutside(opens, closes, others);
      if (beside === null || (isAddress && cutsAddress(collapsed, opens, closes))) continue;
      const place = { page: line.page, line: line.line, from, to: cut };
      const held = row.taken.some((other) => overlaps(other, place));
      if (held && first) continue;
      const found: Found = {
        text: across ? cellOver(across, at, lines, prepared) : original(line, from, to),
        place,
        key: `${line.line}:${from}-${(lines[last] as ShownLine).line}:${to}`,
        spans: spansOf(prepared, at, from, last, to),
        beside,
      };
      if (!held) return found;
      first = found;
    }
  }
  return first;
}

/** Whether the line after `at` is the next one of the document too. */
const goesOnShown = (shown: readonly ShownLine[], at: number): boolean =>
  at + 1 < shown.length && shown[at]?.apart !== true;

/** The lines given follow each other in their order, as the lines shown do. */
export function findValue(
  value: string,
  lines: readonly ShownLine[],
  row: { others: readonly string[]; taken: readonly Place[] },
): { text: string; place: Place } | null {
  const found = lookUp(value, lines, (at) => goesOnShown(lines, at), row);
  return found && { text: found.text, place: found.place };
}

// ---------- names, limits ----------

export function count(notices: Notices, code: NoticeCode, by = 1): void {
  if (by > 0) notices[code] = (notices[code] ?? 0) + by;
}

const NOTHING_HELD = { others: [], taken: [] } as const;

/**
 * The name as the lines shown have it, or null: where it stands in the same letter case, else in any
 * other. A label `Phone:` keeps its name when a sentence before it says "phone".
 */
function nameInDocument(name: string, shown: readonly ShownLine[]): string | null {
  const follows = (at: number): boolean => goesOnShown(shown, at);
  const found =
    lookUp(name, shown, follows, NOTHING_HELD) ?? lookUp(name, shown, follows, NOTHING_HELD, true);
  return found && cutName(found.text);
}

/** A column the answer names: a known one, or what a new one would be called. */
export interface Column {
  name: string;
  byModel: boolean;
}

/** `shown`: none for a picture, whose names are the model's own words. */
export function columnOf(
  answered: string,
  position: number,
  known: readonly string[],
  shown: readonly ShownLine[],
): Column {
  if (joinSpaces(answered) === '') return { name: `column_${position}`, byModel: false };
  const word = stored(cutName(answered));
  const same = Math.max(findName(known, answered), findName(known, word));
  if (same >= 0) return { name: known[same] as string, byModel: false };
  const written = nameInDocument(answered, shown);
  const name = written ?? word;
  const again = findName(known, name);
  return again >= 0
    ? { name: known[again] as string, byModel: false }
    : { name, byModel: written === null };
}

/** The name of a new table as the document has it, or '' for `Table <n>`. */
function tableName(answered: string, shown: readonly ShownLine[]): string {
  return (joinSpaces(answered) === '' ? null : nameInDocument(answered, shown)) ?? '';
}

const namesLength = (tables: readonly ExtractTable[]): number =>
  tables.reduce((sum, t) => t.columns.reduce((n, c) => n + c.length, sum + t.name.length), 0);

/**
 * Adds a column to a table of `tables` within the limits, the table too when it is not yet one of
 * them; false when a limit is passed. A table without a name of the document is called
 * `Table <number>` as it is added.
 */
export function addColumn(
  tables: ExtractTable[],
  table: ExtractTable,
  column: string,
  number: number,
): boolean {
  const isNew = !tables.includes(table);
  if (isNew && tables.length >= LIMITS.tables) return false;
  if (table.columns.length >= LIMITS.columnsPerTable) return false;
  const name = table.name || `Table ${number}`;
  const length = namesLength(tables) + column.length + (isNew ? name.length : 0);
  if (length > LIMITS.namesCharsInAll) return false;
  table.columns.push(column);
  if (isNew) {
    table.name = name;
    tables.push(table);
  }
  return true;
}

// ---------- the answers ----------

export function checkOpening(
  object: unknown,
  shown: readonly ShownLine[],
): { ok: false } | { ok: true; tables: ExtractTable[]; layout: Layout; notices: Notices } {
  const parsed = openingSchema.safeParse(object);
  if (!parsed.success) return { ok: false };
  const tables: ExtractTable[] = [];
  const answeredNames: string[] = [];
  const answeredTables: ExtractTable[] = [];
  const notices: Notices = {};
  for (const answered of parsed.data.tables) {
    const named = joinSpaces(answered.name) !== '';
    let table = named ? answeredTables[findName(answeredNames, answered.name)] : undefined;
    if (!table) {
      const number = tables.length + 1;
      const name = tableName(answered.name, shown);
      table = (named
        ? tables[
            findName(
              tables.map((t) => t.name),
              name,
            )
          ]
        : undefined) ?? {
        id: `t${number}`,
        name,
        columns: [],
      };
      if (named) {
        answeredNames.push(answered.name);
        answeredTables.push(table);
      }
    }
    // A table that got no column is not one of `tables` and takes no number.
    if (!tables.includes(table)) table.id = `t${tables.length + 1}`;
    for (const [at, word] of answered.columns.entries()) {
      const column = columnOf(word, at + 1, table.columns, shown);
      if (findName(table.columns, column.name) >= 0) continue;
      if (!addColumn(tables, table, column.name, tables.length + 1))
        count(notices, 'columns_over_limit');
      else if (column.byModel) count(notices, 'column_named_by_ai');
    }
  }
  return { ok: true, tables, layout: parsed.data.layout, notices };
}

/** A row that passed the checks: its values by the column they were answered for. */
interface Kept {
  values: { column: number; found: Found }[];
}

const covers = (found: Found, group: Span): boolean =>
  found.spans.some(({ at, from, to }) => at === group.at && from <= group.from && group.to <= to);

/**
 * The values of a row in the lines it cites, and how many of its cells are lost. `234` of `1 234`
 * is a value only when another value of the row stands on the `1`: a `1` elsewhere, or one the model
 * gave and the document does not have, holds nothing.
 */
function valuesOf(
  cells: readonly (string | null)[],
  lines: readonly ShownLine[],
  follows: (index: number) => boolean,
): { values: Kept['values']; lost: number; over: number } {
  const filled = cells.flatMap((cell, column) =>
    cell === null || cell.trim() === '' ? [] : [{ cell, column }],
  );
  // A table holds no more columns, and the time of a row grows with the square of its cells.
  const asked = filled.slice(0, LIMITS.columnsPerTable);
  let values: Kept['values'] = [];
  // The longest first, so that the `1` of `Item 1` is not taken for a cell `1`.
  for (const { cell, column } of [...asked].sort((a, b) => b.cell.length - a.cell.length)) {
    const others = asked.filter((other) => other.column !== column).map((other) => other.cell);
    const taken = values.map((value) => value.found.place);
    const found = lookUp(cell, lines, follows, { others, taken });
    if (found) values.push({ column, found });
  }
  for (let before = -1; before !== values.length; ) {
    before = values.length;
    const kept = values;
    values = kept.filter((value) =>
      value.found.beside.every((group) =>
        kept.some((other) => other !== value && covers(other.found, group)),
      ),
    );
  }
  values.sort((a, b) => a.column - b.column);
  return { values, lost: asked.length - values.length, over: filled.length - asked.length };
}

/** A row with the places of its values. */
interface Given {
  row: ExtractedRow;
  keys: ReadonlySet<string>;
}

/**
 * The rows without those that hold only a part of what another row of their table holds, at the same
 * places: a document can ask for each entry once more with one value less.
 */
function withoutParts(given: readonly Given[]): ExtractedRow[] {
  const having = new Map<string, Given[]>();
  const listOf = ({ row }: Given, key: string): string => `${row.table} ${key}`;
  for (const one of given) {
    for (const key of one.keys) {
      const list = having.get(listOf(one, key));
      if (list) list.push(one);
      else having.set(listOf(one, key), [one]);
    }
  }
  const isPart = (one: Given): boolean => {
    // Every row that holds all of it stands in each of its lists: the shortest is looked through.
    const [shortest = []] = [...one.keys]
      .map((key) => having.get(listOf(one, key)) as Given[])
      .sort((a, b) => a.length - b.length);
    return shortest.some(
      ({ keys }) => keys.size > one.keys.size && [...one.keys].every((key) => keys.has(key)),
    );
  };
  return given.filter((one) => !isPart(one)).map(({ row }) => row);
}

/** The highest number of an id `t1`, `t2`, ...; a new table gets the next. */
export const highestId = (tables: readonly ExtractTable[]): number =>
  tables.reduce((n, t) => Math.max(n, Number(/^t(\d+)$/.exec(t.id)?.[1] ?? 0)), 0);

/**
 * The tables one answer fills, the same for a text and a picture (picture-answer.ts): `known`, and
 * each new table and column, within the limits, once a row fills it. `notices` is added to.
 */
export function answeredTables(
  known: readonly ExtractTable[],
  shown: readonly ShownLine[],
  notices: Notices,
) {
  const tables = known.map((t) => ({ ...t, columns: [...t.columns] }));
  const started: { word: string; table: ExtractTable }[] = [];
  const added: { table: ExtractTable; name: string; byModel: boolean }[] = [];
  let highest = highestId(tables);

  /** By id, by name (a known name is kept cut), or a new one, not yet one of `tables`. */
  function tableOf(answered: string): ExtractTable {
    const names = tables.map((t) => t.name);
    let table =
      tables.find((t) => t.id === answered) ??
      tables[findName(names, answered)] ??
      tables[findName(names, cutName(answered))] ??
      started[
        findName(
          started.map((s) => s.word),
          answered,
        )
      ]?.table;
    if (!table) {
      table = { id: '', name: tableName(answered, shown), columns: [] };
      if (joinSpaces(answered) !== '') started.push({ word: answered, table });
    }
    return table;
  }

  /** The names of the answered columns that a row fills (`filled`), in the order of the answer;
   * undefined for the others and past a limit. */
  function namesOf(
    table: ExtractTable,
    columns: readonly Column[],
    filled: ReadonlySet<number>,
  ): (string | undefined)[] {
    return columns.map((column, at) => {
      if (!filled.has(at)) return undefined;
      const same = findName(table.columns, column.name);
      if (same >= 0) return table.columns[same];
      const isNew = !tables.includes(table);
      if (!addColumn(tables, table, column.name, highest + 1)) return undefined;
      if (isNew) {
        highest += 1;
        table.id = `t${highest}`;
      }
      added.push({ table, name: column.name, byModel: column.byModel });
      return column.name;
    });
  }

  /** The values of a row by the names of their columns, in the order of the table. */
  function cellsOf<Value extends { text: string }>(
    table: ExtractTable,
    names: readonly (string | undefined)[],
    values: readonly { column: number; found: Value }[],
  ): { name: string; found: Value }[] {
    const cells = new Map<string, Value>();
    for (const { column, found } of values) {
      const name = names[column];
      if (name === undefined) count(notices, 'columns_over_limit');
      else if (!cells.has(name)) cells.set(name, found);
      // Two columns of one name: the second value has no place, which is said.
      else if (cells.get(name)?.text !== found.text) count(notices, 'row_shape');
    }
    return table.columns.flatMap((name) => {
      const found = cells.get(name);
      return found ? [{ name, found }] : [];
    });
  }

  /** With the rows that are kept: a new column that only dropped rows filled is none. */
  function settle(rows: readonly ExtractedRow[]): void {
    const filledNow = new Set(
      rows.flatMap((row) => Object.keys(row.cells).map((name) => `${row.table} ${name}`)),
    );
    for (const { table, name, byModel } of added) {
      if (!filledNow.has(`${table.id} ${name}`)) {
        table.columns = table.columns.filter((column) => column !== name);
      } else if (byModel) count(notices, 'column_named_by_ai');
    }
  }

  return { tables, tableOf, namesOf, cellsOf, settle };
}

export function checkPiece(input: {
  piece: LinePiece;
  object: unknown;
  shown: readonly ShownLine[];
  tables: readonly ExtractTable[];
}):
  | { ok: false }
  | {
      ok: true;
      tables: ExtractTable[];
      rows: ExtractedRow[];
      unused: number[];
      notices: Notices;
    } {
  const parsed = pieceSchema.safeParse(input.object);
  if (!parsed.success) return { ok: false };
  const { piece, shown } = input;
  const given: Given[] = [];
  const notices: Notices = {};
  const { tables, tableOf, namesOf, cellsOf, settle } = answeredTables(
    input.tables,
    shown,
    notices,
  );
  const position = new Map(shown.map((line, at) => [line.line, at]));
  const used = new Set<number>();
  const places = new Map<ExtractTable, Set<string>>();

  for (const answered of parsed.data.tables) {
    const table = tableOf(answered.table);
    const columns = answered.columns.map((word, at) =>
      columnOf(word, at + 1, table.columns, shown),
    );
    const seen = places.get(table) ?? new Set<string>();
    places.set(table, seen);

    const kept: Kept[] = [];
    for (const row of answered.rows) {
      const cited = [...new Set(row.lines)]
        .flatMap((line) => position.get(line) ?? [])
        .sort((a, b) => a - b);
      for (const at of cited) used.add((shown[at] as ShownLine).line);
      if (
        row.cells.length !== columns.length ||
        cited.length === 0 ||
        cited.length > LIMITS.linesPerRow
      ) {
        count(notices, 'row_shape');
        continue;
      }
      const lines = cited.map((at) => shown[at] as ShownLine);
      const follows = (at: number): boolean =>
        cited[at + 1] === (cited[at] as number) + 1 && goesOnShown(shown, cited[at] as number);
      const { values, lost, over } = valuesOf(row.cells, lines, follows);
      // The row is of the piece that holds its last line; the piece beside it gives the others. That
      // is the last line with a value: a line cited for nothing would give the row twice, or never.
      const lastCited = lines.length - 1;
      const last =
        values.length === 0
          ? lastCited
          : Math.max(...values.map((value) => (value.found.spans.at(-1) as Span).at));
      if (!(lines[last] as ShownLine).own) {
        if ((lines[lastCited] as ShownLine).own) {
          count(notices, 'row_shape');
          count(notices, 'value_not_in_document', lost);
        }
        continue;
      }
      const key = values
        .map((value) => value.found.key)
        .sort()
        .join(' ');
      if (values.length > 0 && seen.has(key)) {
        count(notices, 'row_shape');
        continue;
      }
      seen.add(key);
      count(notices, 'value_not_in_document', lost);
      count(notices, 'columns_over_limit', over);
      if (values.length > 0) kept.push({ values });
    }

    const filled = new Set(kept.flatMap((row) => row.values.map((value) => value.column)));
    const names = namesOf(table, columns, filled);
    for (const row of kept) {
      const entries = cellsOf(table, names, row.values);
      if (entries.length === 0) continue;
      given.push({
        keys: new Set(entries.map(({ found }) => found.key)),
        row: {
          id: '',
          table: table.id,
          cells: Object.fromEntries(entries.map(({ name, found }) => [name, found.text])),
          places: Object.fromEntries(
            entries.map(({ name, found }) => [name, { place: found.place, from: 'text' as const }]),
          ),
        },
      });
    }
  }
  const rows = withoutParts(given);
  for (const [at, row] of rows.entries()) row.id = `${piece.id}.${at + 1}`;
  count(notices, 'row_shape', given.length - rows.length);
  settle(rows);

  const unused = shown
    .filter((line) => line.own && line.text.trim() !== '' && !used.has(line.line))
    .map((line) => line.line);
  count(notices, 'lines_unused', unused.length);
  return { ok: true, tables, rows, unused, notices };
}
