/// <reference lib="es2024.string" />
// From a vendor's values to cells (docs/design/part-40-sources.md section 4, "Rules every source
// obeys", with V3, V8 and V11 of part-40-sources-review.md). Pure, and nothing here throws,
// whatever it is given: the values come from outside.

import type { Cell } from '@erp/intake';
import { type Paged, SOURCE_LIMITS, type SourceField, type SourceNotice } from './define.ts';

const listOf = <T>(value: readonly T[]): readonly T[] => (Array.isArray(value) ? value : []);

/** Text PostgreSQL takes (V3): without U+0000, and U+FFFD for each broken surrogate half. */
export function cleanText(s: string): string {
  return typeof s === 'string' ? s.replaceAll('\u0000', '').toWellFormed() : '';
}

/** 21 digits hold every double's shortest form (at most 17 significant ones). */
const PLAIN = new Intl.NumberFormat('en-US', { useGrouping: false, maximumSignificantDigits: 21 });

/** The shortest decimal that reads back as `n`, without an exponent. */
function decimalOf(n: number): string {
  const short = String(n);
  return short.includes('e') ? PLAIN.format(n) : short;
}

/**
 * JSON text cleaned as `cleanText` cleans text: `JSON.stringify` writes U+0000 and the broken
 * halves (only those) as escapes, in keys as in values.
 */
function jsonOf(value: object): Cell {
  try {
    const json: string | undefined = JSON.stringify(value);
    if (json === undefined) return null;
    return json.replace(/\\(?:u[0-9a-f]{4}|.)/g, (written) => {
      if (written === '\\u0000') return '';
      return written.startsWith('\\ud') ? '\uFFFD' : written;
    });
  } catch {
    return null;
  }
}

/**
 * Any value as a cell: text as it is (cleaned, not trimmed), a number as its shortest decimal, a
 * boolean as `true` or `false`, an object or array as its JSON text. Nothing, empty text, NaN, the
 * infinities and what JSON cannot write are `null`.
 */
export function cellOf(value: unknown): Cell {
  switch (typeof value) {
    case 'string':
      return cleanText(value) || null;
    case 'number':
      return Number.isFinite(value) ? decimalOf(value) : null;
    case 'boolean':
    case 'bigint':
      return String(value);
    case 'object':
      return value === null ? null : jsonOf(value);
    default:
      return null;
  }
}

/**
 * Column names that are unique and never empty (part 40, 14.1): an empty name is `column_<n>` (n
 * from 1), a repeated one `<name>_2`, `<name>_3`. A made name that meets a given one, before or
 * after it, takes the next number: a name the vendor gave is never changed for a made one.
 */
export function uniqueColumns(names: readonly string[]): string[] {
  const given = Array.from(listOf(names), cleanText);
  const taken = new Set(given);
  const kept = new Set<string>();
  /** The last number used per name, so that a name repeated often stays cheap. */
  const numbers = new Map<string, number>();
  return given.map((name, i) => {
    const base = name === '' ? `column_${i + 1}` : name;
    if (name === '' ? !taken.has(base) : !kept.has(base)) {
      taken.add(base);
      kept.add(base);
      return base;
    }
    let n = numbers.get(base) ?? 1;
    let made: string;
    do {
      n += 1;
      made = `${base}_${n}`;
    } while (taken.has(made));
    numbers.set(base, n);
    taken.add(made);
    return made;
  });
}

/**
 * The pages of `fields` as the one list a read is given. A page cannot know the names of another,
 * so the columns are made unique here, over all pages; at most `SOURCE_LIMITS.fields` are kept, and
 * the rest is one notice `too_many_fields` with its count, after the notices of the pages.
 */
export function joinFields(pages: readonly Paged<SourceField>[]): {
  fields: SourceField[];
  notices: SourceNotice[];
} {
  const all = listOf(pages)
    .flatMap((page) => listOf(page?.items))
    .filter((field) => field !== null && typeof field === 'object');
  const columns = uniqueColumns(all.map((field) => field.column));
  const fields = all
    .slice(0, SOURCE_LIMITS.fields)
    .map((field, i) => ({ ...field, column: columns[i] as string }));
  const notices = listOf(pages).flatMap((page) => listOf(page?.notices ?? []));
  const count = all.length - fields.length;
  if (count > 0) notices.push({ code: 'too_many_fields', count });
  return { fields, notices };
}

type Options = NonNullable<SourceField['options']>;

/**
 * The labels of a list of options by their ids, made once for each list: 100,000 options, which one
 * answer can hold, gone through for every chosen value of a page would hold the worker for minutes.
 */
const labelsOf = new WeakMap<Options, ReadonlyMap<Cell, Cell>>();

function labelsIn(options: Options): ReadonlyMap<Cell, Cell> {
  const made = labelsOf.get(options);
  if (made !== undefined) return made;
  const labels = new Map<Cell, Cell>();
  for (const option of options) {
    const id = cellOf(option?.value);
    // Of two options with one id the first counts.
    if (!labels.has(id)) labels.set(id, cellOf(option?.label));
  }
  labelsOf.set(options, labels);
  return labels;
}

/** Whether one of the options has this id. The list is gone through once, as for `choiceCell`. */
export const hasOption = (options: SourceField['options'], id: string): boolean =>
  Array.isArray(options) && labelsIn(options).has(id);

/**
 * The label of a chosen option, or the labels of several (a list) joined by `|`. Ids are compared
 * as text, since a vendor sends one as a number here and as text there. An id without an option
 * gives the id itself. A `|` inside a label or an id is written `/`, so the cell splits right.
 * A list of options is read once and must not change afterwards. A cell longer than a cell may be
 * goes no further than the label that made it so: the runner cuts and counts it.
 */
export function choiceCell(value: unknown, options: SourceField['options']): Cell {
  const known = Array.isArray(options) ? labelsIn(options) : null;
  let cell: Cell = null;
  for (const chosen of Array.isArray(value) ? value : [value]) {
    const id = cellOf(chosen);
    if (id === null) continue;
    const label = (known?.get(id) ?? id).replaceAll('|', '/');
    cell = cell === null ? label : `${cell}|${label}`;
    if (cell.length > SOURCE_LIMITS.cellChars) break;
  }
  return cell;
}

const DATE = /^\d{4}-\d\d-\d\d$/;
/** `YYYY-MM-DD HH:MM:SS`, read as UTC. */
const PLAIN_TIME = /^(\d{4}-\d\d-\d\d) (\d\d:\d\d:\d\d)$/;
/** RFC 3339: a fraction of any length, then `Z` or an offset. */
const RFC_3339 =
  /^(\d{4}-\d\d-\d\d)[Tt ](\d\d:\d\d:\d\d)(?:\.(\d+))?(?:[Zz]|([+-])([01]\d|2[0-3]):([0-5]\d))$/;

/** The moment of a UTC date and time, or `null` for one no calendar has (30 February, 24:00). */
function momentOf(date: string, time: string, ms: string): number | null {
  const at = Date.parse(`${date}T${time}.${ms}Z`);
  // A day past the month's end would roll over: what is written back must be what was read.
  if (Number.isNaN(at) || !new Date(at).toISOString().startsWith(`${date}T${time}`)) return null;
  return at;
}

/**
 * A vendor's time as `YYYY-MM-DDTHH:mm:ss.sssZ`, always with milliseconds, so that two of them
 * compare as text and no change within a second is lost; a plain date stays as it is. Anything else
 * is `null`, a time without a zone other than `YYYY-MM-DD HH:MM:SS` and a leap second included.
 */
export function isoTime(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  if (DATE.test(value)) return momentOf(value, '00:00:00', '000') === null ? null : value;
  const match = PLAIN_TIME.exec(value) ?? RFC_3339.exec(value);
  if (match === null) return null;
  const [, date = '', time = '', fraction = '', sign, hours, minutes] = match;
  const local = momentOf(date, time, fraction.slice(0, 3).padEnd(3, '0'));
  if (local === null) return null;
  const offset = sign === undefined ? 0 : (Number(hours) * 60 + Number(minutes)) * 60_000;
  const iso = new Date(sign === '-' ? local + offset : local - offset).toISOString();
  // An offset can move the first and the last day out of the four-digit years.
  return DATE.test(iso.slice(0, 10)) ? iso : null;
}
