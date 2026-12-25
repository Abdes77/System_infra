// What each column of a table of text cells holds and how it is written (design part 40, 14.3).
// A column is judged on its cells alone, never on its header; the same table gives the same answer.
import { parsePhoneNumberFromString } from 'libphonenumber-js';
import {
  currenciesOf,
  DATE_SHAPES,
  type DateReading,
  dateReadings,
  dateTimeReadings,
  NUMBER_FORMATS,
  readDecimal,
  splitMark,
} from './shapes.ts';
import type { SourceTable } from './table.ts';
import type { ColumnKind, ColumnProfile } from './types.ts';

type Format = NonNullable<ColumnProfile['format']>;
/** What a kind that holds says; `reads` is absent for a kind that every cell reads as. */
interface Found {
  kind: ColumnKind;
  reads?: number;
  format?: Format;
}

const DEFAULT_SAMPLE = 1000;
const MAX_DISTINCT = 1000;
const MAX_EXAMPLES = 5;
const EXAMPLE_LENGTH = 80;

/** The share of cells a kind needs: 95 %, counted in whole numbers. */
const enough = (reads: number, sampled: number) => reads * 100 >= sampled * 95;

/** How many cells read; 0 as soon as too many do not for the kind to hold. */
function countReads(cells: readonly string[], reads: (cell: string) => boolean): number {
  let misses = 0;
  for (const cell of cells) {
    if (!reads(cell) && !enough(cells.length - ++misses, cells.length)) return 0;
  }
  return cells.length - misses;
}

// ---- yes and no

const PAIRS = [
  ['true', 'false'],
  ['yes', 'no'],
  ['y', 'n'],
  ['ja', 'nej'],
  ['j', 'n'],
  ['sant', 'falskt'],
] as const;

function findBoolean(cells: readonly string[]): Found | null {
  const words = cells.map((cell) => (cell.length > 20 ? '' : cell.toLowerCase()));
  const seen = new Set(words);
  // `n` alone says nothing: the pairs of one letter need their first word.
  const pairs = PAIRS.filter(([yes, no]) => seen.has(yes) || (yes.length > 1 && seen.has(no)));
  const trueValues = pairs.map(([yes]) => yes);
  const falseValues = [...new Set(pairs.map(([, no]) => no))];
  const known = new Set<string>([...trueValues, ...falseValues]);
  const reads = countReads(words, (word) => known.has(word));
  return reads > 0 ? { kind: 'boolean', reads, format: { trueValues, falseValues } } : null;
}

// ---- addresses and telephone numbers

/** `^[^\s@]+@[^\s@]+\.[^\s@]+$` in linear time: one `@`, and a dot inside what follows it. */
function isEmail(cell: string): boolean {
  if (cell.length > 254 || !/^[^\s@]+@[^\s@]+$/.test(cell)) return false;
  const domain = cell.slice(cell.indexOf('@') + 1);
  return domain.lastIndexOf('.', domain.length - 2) > 0;
}

/** The last labels a web address without `www.` or a scheme may have. */
const HOST_ENDS = new Set(
  'com net org info biz io co app dev eu se no dk fi de uk us ca nl fr es it pl nu ai'.split(' '),
);

function isUrl(cell: string): boolean {
  if (cell.length > 2000 || /\s/.test(cell)) return false;
  if (/^(?:https?:\/\/|www\.)./i.test(cell)) return true;
  const path = cell.indexOf('/');
  const labels = (path < 0 ? cell : cell.slice(0, path)).split('.');
  return (
    labels.length > 1 &&
    HOST_ENDS.has((labels.at(-1) as string).toLowerCase()) &&
    labels.every((label) => /^[\p{L}\d-]+$/u.test(label))
  );
}

const PHONE_SIGNS = /^\+?[\d \u00a0\u202f\-/.()]+$/;
const AMERICAN = /^(?:\(\d{3}\) \d{3}-\d{4}|\d{3}-\d{3}-\d{4}|\d{3}\.\d{3}\.\d{4})$/;
/** Three numbers with a year of four digits, whether a calendar has the day or not. */
const DATE_LIKE = /^(?:\d{4}([/.-])\d{1,2}\1\d{1,2}|\d{1,2}([/.-])\d{1,2}\2\d{4})$/;

function isPhone(cell: string): boolean {
  if (cell.length > 40 || !PHONE_SIGNS.test(cell)) return false;
  const digits = cell.replace(/\D/g, '');
  if (digits.length < 7 || digits.length > 15) return false;
  // Whether a number of a possible length is in use is asked when a plan is applied, not here.
  if (cell.startsWith('+')) return parsePhoneNumberFromString(cell)?.isPossible() === true;
  if (cell.startsWith('00')) {
    return parsePhoneNumberFromString(`+${cell.slice(2)}`)?.isValid() === true;
  }
  if (AMERICAN.test(cell)) return true;
  // `0.9134567` and `-0.1277583` are decimal numbers, `05/06/2024` is a date.
  if (readDecimal(cell, { decimal: '.' }) !== null || DATE_LIKE.test(cell)) return false;
  return /^0[1-9]/.test(digits) && digits.length >= 8 && digits.length <= 11;
}

// ---- dates

const FIRST_PLACE = new Map<string, number>(DATE_SHAPES.map((shape, index) => [shape, index]));
const datePart = (pattern: string) =>
  FIRST_PLACE.get(pattern.replace(/(?:, |'T'| )(?:HH|h):.*$/, '')) as number;

/**
 * The pattern that reads the most cells. Day and month that cannot be told apart give several:
 * day first, then month first, then year first.
 */
function findDate(
  kind: 'date' | 'dateTime',
  cells: readonly string[],
  readings: (cell: string) => DateReading[],
): Found | null {
  const counts = new Map<string, number>();
  const anyShape = countReads(cells, (cell) => {
    const found = readings(cell);
    for (const { pattern } of found) counts.set(pattern, (counts.get(pattern) ?? 0) + 1);
    return found.length > 0;
  });
  if (anyShape === 0) return null;
  const reads = Math.max(...counts.values());
  if (!enough(reads, cells.length)) return null;
  const best = [...counts.keys()]
    .filter((pattern) => counts.get(pattern) === reads)
    .sort((a, b) => datePart(a) - datePart(b));
  const format: Format = { date: best[0] as string };
  if (best.length > 1) format.dateAlternatives = best;
  return { kind, reads, format };
}

// ---- numbers and amounts

const NUMBER_SIGNS = /^[-\u2212+(]?\d[\d .,'\u2019\u00a0\u202f]*\)?$/;
const WHOLE = /^(?:0|[1-9]\d*)$/;

interface Numbers {
  reads: number;
  /** The value of each cell, null where it holds no number. */
  values: (string | null)[];
  /** Empty when the cells leave the decimal sign open. */
  format: Pick<Format, 'decimal' | 'thousands'>;
}

/** The cells as numbers, under the signs that read the most of them; null when too few read. */
function readNumbers(cells: readonly string[]): Numbers | null {
  if (countReads(cells, (cell) => cell.length <= 64 && NUMBER_SIGNS.test(cell)) === 0) return null;
  const tries = NUMBER_FORMATS.map((format) => {
    const values = cells.map((cell) => readDecimal(cell, format));
    return { format, values, reads: values.filter((value) => value !== null).length };
  });
  const reads = Math.max(...tries.map((one) => one.reads));
  if (!enough(reads, cells.length)) return null;
  const best = tries.filter((one) => one.reads === reads);
  const { values, format } = best[0] as (typeof tries)[number];
  const settled = best.every((one) => one.values.every((value, i) => value === values[i]));
  return { reads, values, format: settled ? { ...format } : {} };
}

/** The ISO code all marks can mean, else the sign several currencies use, else none. */
function currencyOf(marks: ReadonlySet<string>): string | undefined {
  const [first = [], ...others] = [...marks].map(currenciesOf);
  const common = first.filter((code) => others.every((codes) => codes.includes(code)));
  if (common.length === 1) return common[0];
  if (common.length === 0) return undefined;
  const [mark] = marks;
  return mark === 'kr.' || mark === ':-' ? 'kr' : mark;
}

/** `CUP-1041`: an article code whose letters happen to be a currency, not a negative amount. */
const CODE_LIKE_AMOUNT = /^[A-Z]{3}-\d+$/;

function findMoney(cells: readonly string[]): Found | null {
  if (countReads(cells, (cell) => CODE_LIKE_AMOUNT.test(cell)) > 0) return null;
  const parts = cells.map(splitMark);
  const half = (marked: number) => marked * 2 >= cells.length;
  if (!half(parts.filter(({ mark }) => mark !== null).length)) return null;
  const numbers = readNumbers(parts.map(({ amount }) => amount));
  if (numbers === null) return null;
  const marks = parts.flatMap(({ mark }, i) =>
    mark !== null && numbers.values[i] !== null ? [mark] : [],
  );
  if (!half(marks.length)) return null;
  const currency = currencyOf(new Set(marks));
  const format = { ...numbers.format, ...(currency === undefined ? {} : { currency }) };
  return { kind: 'money', reads: numbers.reads, format };
}

/** An identifier, a number or neither: which of the two depends on how the numbers are written. */
function findIdentifierOrNumber(cells: readonly string[]): Found | null {
  const numbers = readNumbers(cells);
  const isAmount =
    numbers?.values.some((value, i) => value !== null && !WHOLE.test(cells[i] as string)) ?? false;
  if (
    !isAmount &&
    cells.length >= 2 &&
    cells.every(
      (cell) => cell.length <= 64 && /^[\p{L}\d._/#:-]+$/u.test(cell) && /\d/.test(cell),
    ) &&
    new Set(cells).size === cells.length
  ) {
    const whole = cells.every((cell) => WHOLE.test(cell));
    return { kind: 'identifier', ...(whole ? { format: { decimal: '.' } } : {}) };
  }
  return numbers && { kind: 'number', reads: numbers.reads, format: numbers.format };
}

// ---- texts

/** At most 20 different values, each used five times on average, none long. */
function isChoice(values: readonly string[]): boolean {
  const different = new Set(values);
  return (
    different.size > 0 &&
    different.size <= 20 &&
    different.size * 5 <= values.length &&
    [...different].every((value) => value.length <= 60)
  );
}

function findMultiChoice(cells: readonly string[]): Found | null {
  for (const separator of [';', '|', ',']) {
    const lists = cells.filter((cell) => cell.includes(separator));
    if (lists.length === 0) continue;
    const split = (cell: string) =>
      cell
        .split(separator)
        .map((piece) => piece.trim())
        .filter((piece) => piece !== '');
    if (!isChoice(cells.flatMap(split))) continue;
    // `Stockholm, Sweden` is one value: a list has pieces that also stand alone.
    const whole = new Set(cells);
    if (separator === ',' && !lists.some((cell) => split(cell).some((piece) => whole.has(piece)))) {
      continue;
    }
    return { kind: 'multiChoice', format: { separator } };
  }
  return null;
}

const isLong = (cell: string) => cell.length > 255 || /[\r\n]/.test(cell);

// ---- the column

/** The first kind that holds. */
function findKind(cells: readonly string[]): Found {
  if (cells.length === 0) return { kind: 'empty' };
  const share = (kind: ColumnKind, test: (cell: string) => boolean): Found | null => {
    const reads = countReads(cells, test);
    return reads > 0 ? { kind, reads } : null;
  };
  return (
    findBoolean(cells) ??
    share('email', isEmail) ??
    share('url', isUrl) ??
    findDate('date', cells, dateReadings) ??
    findDate('dateTime', cells, dateTimeReadings) ??
    findMoney(cells) ??
    share('phone', isPhone) ??
    findIdentifierOrNumber(cells) ??
    (cells.some(isLong) ? { kind: 'longText' } : null) ??
    findMultiChoice(cells) ??
    (isChoice(cells) ? { kind: 'choice' } : { kind: 'text' })
  );
}

/** The first `EXAMPLE_LENGTH` units, one less when that would split a surrogate pair. */
function cut(value: string): string {
  if (value.length <= EXAMPLE_LENGTH) return value;
  const splits = /^[\ud800-\udbff][\udc00-\udfff]$/.test(
    value.slice(EXAMPLE_LENGTH - 1, EXAMPLE_LENGTH + 1),
  );
  return value.slice(0, splits ? EXAMPLE_LENGTH - 1 : EXAMPLE_LENGTH);
}

/** Column `index` trimmed: how many cells hold something, and the evenly spread sample of them. */
function sampleColumn(table: SourceTable, index: number, size: number) {
  const filledRows: number[] = [];
  const textAt = (r: number) => {
    const cell = table.rows[r]?.[index];
    return typeof cell === 'string' ? cell.trim() : '';
  };
  for (let r = 0; r < table.rows.length; r++) if (textAt(r) !== '') filledRows.push(r);
  const filled = filledRows.length;
  const cells =
    filled <= size
      ? filledRows.map(textAt)
      : Array.from({ length: size }, (_, i) =>
          textAt(filledRows[Math.floor((i * filled) / size)] as number),
        );
  return { filled, cells };
}

/**
 * What every column holds. `sampleRows` (1,000) is the largest number of filled cells looked at in
 * a column. It accepts any table, also one `assertTable` refuses: a cell that is missing is empty.
 */
export function detectColumns(
  table: SourceTable,
  options: { sampleRows?: number } = {},
): ColumnProfile[] {
  const { sampleRows = DEFAULT_SAMPLE } = options;
  const size = Number.isInteger(sampleRows) && sampleRows > 0 ? sampleRows : DEFAULT_SAMPLE;
  return table.columns.map((name, index) => {
    const { filled, cells } = sampleColumn(table, index, size);
    const distinct = new Set(cells);
    const { kind, reads = cells.length, format = {} } = findKind(cells);
    return {
      index,
      name,
      filled,
      distinct: Math.min(distinct.size, MAX_DISTINCT),
      kind,
      confidence: cells.length === 0 ? 1 : Math.round((reads / cells.length) * 10_000) / 10_000,
      ...(Object.keys(format).length > 0 ? { format } : {}),
      examples: [...distinct].slice(0, MAX_EXAMPLES).map(cut),
    };
  });
}
