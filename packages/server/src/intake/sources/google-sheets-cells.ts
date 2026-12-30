// The pure part of the source `google_sheets` (step TIMPVGS06): a pasted link to an id, the header
// of a tab, the columns with their types, and a cell of Google's answer to our text. No call is made
// here and nothing throws: every value comes from outside. What is lost is counted, never guessed.

import type { Cell } from '@erp/intake';
import { isValidTimeZone, zonedInstant } from '@erp/scheduling';
import { columnLetters, type SheetCell } from '../../connectors/types/google.ts';
import { cellOf, cleanText, isoTime } from './cells.ts';
import { SOURCE_LIMITS, type SourceField, type SourceNotice } from './define.ts';

/** A row of a sheet as the connector gives it; `null` (or a hole) is an empty cell. */
export type SheetRow = readonly (SheetCell | null)[];

const rowOf = (row: unknown): SheetRow => (Array.isArray(row) ? (row as SheetRow) : []);

/** A cell as it really is, or `null` for anything that is not a cell. */
const objectCell = (cell: unknown): SheetCell | null =>
  typeof cell === 'object' && cell !== null ? (cell as SheetCell) : null;

const isError = (cell: SheetCell): cell is Extract<SheetCell, { e: unknown }> => 'e' in cell;

/** Filled: a value that is not empty, or an error. */
function isFilled(cell: unknown): boolean {
  const known = objectCell(cell);
  return known !== null && (isError(known) || cellOf(known.v) !== null);
}

const filledCells = (row: unknown): number => rowOf(row).filter(isFilled).length;

// Links

const BARE_ID = /^[A-Za-z0-9_-]{20,128}$/;
const SHEET_LINK =
  /^(?:https?:\/\/)?docs\.google\.com\/spreadsheets\/(?:u\/\d+\/)?d\/([A-Za-z0-9_-]{20,128})(?:[/?#][\s\S]*)?$/;

/** The id of the spreadsheet of a pasted link or a bare id, else `null`. */
export function readLink(text: string): string | null {
  if (typeof text !== 'string') return null;
  const trimmed = text.trim();
  if (BARE_ID.test(trimmed)) return trimmed;
  return SHEET_LINK.exec(trimmed)?.[1] ?? null;
}

// The header

/** The row that names the columns. `sure` is false when it has only one filled cell. */
export function headerOf(rows: readonly SheetRow[]): { index: number; sure: boolean } | null {
  if (!Array.isArray(rows)) return null;
  let single: number | null = null;
  for (let index = 0; index < rows.length; index += 1) {
    const filled = filledCells(rows[index]);
    if (filled >= 2) return { index, sure: true };
    if (filled === 1) single ??= index;
  }
  return single === null ? null : { index: single, sure: false };
}

/**
 * How many rows below the header have more filled cells than it. A title of two cells above the real
 * header is taken for the header, and shows itself so; so does a column that has no name.
 */
export function fullerRows(header: SheetRow, below: readonly SheetRow[]): number {
  const own = filledCells(header);
  return (Array.isArray(below) ? below : []).filter((row) => filledCells(row) > own).length;
}

/** What the sheet shows in a header cell, trimmed; empty for none. */
export function headerText(cell: SheetCell | null | undefined): string {
  const known = objectCell(cell);
  if (known === null || isError(known)) return '';
  const shown = typeof known.f === 'string' ? known.f : (cellOf(known.v) ?? '');
  return cleanText(shown).trim();
}

// Currency

const CURRENCY_CODES: ReadonlySet<string> = new Set(Intl.supportedValuesOf('currency'));
/** Signs that belong to one currency, not next to a letter: `E£` is the pound of Egypt. */
const OWN_SIGNS: readonly (readonly [RegExp, string])[] = [
  [/(?<!\p{L})€(?!\p{L})/u, 'EUR'],
  [/(?<!\p{L})£(?!\p{L})/u, 'GBP'],
  [/(?<!\p{L})zł(?!\p{L})/u, 'PLN'],
  [/(?<!\p{L})₹(?!\p{L})/u, 'INR'],
  [/(?<!\p{L})₺(?!\p{L})/u, 'TRY'],
  [/(?<!\p{L})₴(?!\p{L})/u, 'UAH'],
  [/(?<!\p{L})₪(?!\p{L})/u, 'ILS'],
  [/(?<!\p{L})₩(?!\p{L})/u, 'KRW'],
];
/** A shared sign, told apart by the Windows language number Google writes behind it. */
const SHARED_SIGNS: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  kr: { '41D': 'SEK', '414': 'NOK', '814': 'NOK', '406': 'DKK', '40F': 'ISK' },
  $: { '409': 'USD', '1009': 'CAD', C09: 'AUD', '1409': 'NZD', '80A': 'MXN' },
  '¥': { '411': 'JPY', '804': 'CNY' },
};
/** `[$symbol-language]`. Neither part takes a bracket, so that the search stays linear. */
const BRACKET = /\[\$([^\][-]*)(?:-([^\][]*))?\]/g;
const QUOTED = /"[^"]*"/g;
const CODE = /(?<!\p{L})[A-Z]{3}(?!\p{L})/gu;

/**
 * A currency is not looked for in a pattern or shown form that is longer: it counts as not clear, and
 * is said. A judgement, since no sheet of a real person was seen: the patterns known have under 50.
 */
const FORMAT_CHARS = 1_000;

/** The one value of a list whose entries all agree, else `null`. */
const onlyOne = (values: readonly string[]): string | null =>
  new Set(values).size === 1 ? (values[0] as string) : null;

/** The ISO code of a currency cell, only where its pattern or shown form makes it clear. */
export function currencyOf(pattern?: string, shown?: string): string | null {
  const format = typeof pattern === 'string' ? pattern : '';
  const text = typeof shown === 'string' ? shown : '';
  if (format.length > FORMAT_CHARS || text.length > FORMAT_CHARS) return null;
  const brackets = [...format.matchAll(BRACKET)];
  const places = [
    ...brackets.map((found) => found[1] ?? ''),
    ...(format.match(QUOTED) ?? []),
    text,
  ];
  // One search over all places: a line break parts them, as the edge of a text would.
  const codes = (places.join('\n').match(CODE) ?? []).filter((code) => CURRENCY_CODES.has(code));
  if (codes.length > 0) return onlyOne(codes);
  const signs = OWN_SIGNS.filter(([sign]) => sign.test(format) || sign.test(text));
  if (signs.length > 0) return onlyOne(signs.map(([, code]) => code));
  const shared = brackets.flatMap(([, symbol = '', language = '']) => {
    // Danish and Icelandic kroner are written `kr.`.
    const sign = symbol.trim().replace(/^kr\.$/, 'kr');
    if (!Object.hasOwn(SHARED_SIGNS, sign)) return [];
    const known = SHARED_SIGNS[sign] as Readonly<Record<string, string>>;
    const number = language.toUpperCase().replace(/^0+/, '');
    // One that is not clear makes the whole not clear, whatever stands next to it.
    return [Object.hasOwn(known, number) ? (known[number] as string) : ''];
  });
  return onlyOne(shared) || null;
}

// Numbers, dates and times

const DAY_SECONDS = 86_400;
const DAY_MS = DAY_SECONDS * 1000;
/** Days from 1899-12-30, the day 0 of a sheet, to 1970-01-01. */
const EPOCH_DAY = 25_569;
/** Days since 1970 of the first and the last day a date may be. */
const FIRST_DAY = Date.parse('0001-01-01T00:00:00Z') / DAY_MS;
const LAST_DAY = Date.parse('9999-12-31T00:00:00Z') / DAY_MS;

/** `YYYY-MM-DDTHH:mm:ss` of seconds since 1970, a wall clock without a zone. */
const wallClock = (seconds: number): string => new Date(seconds * 1000).toISOString().slice(0, 19);

interface Made {
  text: Cell;
  notice?: 'time_cut' | 'time_zone_unknown';
}

/** `null` for a date outside the years 1 to 9999: the number stays. */
function dateOf(serial: number): Made | null {
  const days = Math.floor(serial);
  const since1970 = days - EPOCH_DAY;
  if (!(since1970 >= FIRST_DAY && since1970 <= LAST_DAY)) return null;
  const text = wallClock(since1970 * DAY_SECONDS).slice(0, 10);
  return serial === days ? { text } : { text, notice: 'time_cut' };
}

const CUSTOM_ZONE = /^GMT([+-])([01]\d|2[0-3]):([0-5]\d)$/;

/**
 * The time zone of a spreadsheet for the cells of one page: `GMT+hh:mm` as it is, a name as the
 * runtime writes it, empty when it is not known. `isValidTimeZone` remembers up to 1,000 texts for the
 * whole process, so made-up names of one vendor's answers would push out everybody's real ones. The
 * runtime also knows `+hh:mm`, of which there are 2,879: such a zone is written `GMT+hh:mm`, which is
 * reckoned here and remembered nowhere.
 */
export function knownZone(zone: string): string {
  if (typeof zone !== 'string' || CUSTOM_ZONE.test(zone)) return zone;
  try {
    const known = new Intl.DateTimeFormat('en-US', { timeZone: zone }).resolvedOptions().timeZone;
    return /^[+-]/.test(known) ? `GMT${known}` : known;
  } catch {
    return '';
  }
}

/** `null` for a local date outside 0001-01-02 to 9999-12-30, where a zone could leave the years. */
function dateTimeOf(serial: number, zone: string): Made | null {
  const seconds = Math.round(serial * DAY_SECONDS) - EPOCH_DAY * DAY_SECONDS;
  const day = Math.floor(seconds / DAY_SECONDS);
  if (!(day >= FIRST_DAY + 1 && day <= LAST_DAY - 1)) return null;
  const local = wallClock(seconds);
  const custom = typeof zone === 'string' ? CUSTOM_ZONE.exec(zone) : null;
  if (custom !== null) {
    const [, sign, hours, minutes] = custom;
    const offset = (sign === '-' ? -1 : 1) * (Number(hours) * 3600 + Number(minutes) * 60);
    return { text: isoTime(`${wallClock(seconds - offset)}Z`) };
  }
  if (typeof zone !== 'string' || !isValidTimeZone(zone)) {
    return { text: local, notice: 'time_zone_unknown' };
  }
  // `zonedInstant` takes hours and minutes; the seconds are added to what it gives.
  const minute = zonedInstant(local.slice(0, 10), local.slice(11, 16), zone);
  const at = new Date(minute.getTime() + Number(local.slice(17, 19)) * 1000);
  return { text: isoTime(at.toISOString()) };
}

/** A time of day; a number that is not one (a duration) is `null`. */
function timeOfDay(serial: number): string | null {
  if (!(serial >= 0 && serial < 1)) return null;
  const seconds = Math.min(Math.round(serial * DAY_SECONDS), DAY_SECONDS - 1);
  return wallClock(seconds).slice(11);
}

const SEPARATORS = /[ \u00a0\u2007\u202f\u2010\u2011()./-]/g;
const DIGITS = /^\d+$/;
const BLANKS = /[ \u00a0\u2007\u202f]/g;
/** A sign, digits with a zero before another digit, and a decimal point: read one way only. */
const PLAIN = /^[+-]?0\d+(?:\.\d+)?$/;
/** One dot before the last three digits of up to six: `01.234` is 1234 or 1.234. */
const ONE_DOT = /^[+-]?\d{1,3}\.\d{3}$/;
/** The first digit is a zero with another digit behind it: `007 kr`, but not `0.50`. */
const LEADING_ZERO = /^\D*0\d/;

/** The shown form of a number when the number would lose a leading zero or `+` of it. */
function keptForm(n: number, shown: unknown): string | null {
  if (typeof shown !== 'string') return null;
  // Some languages write the minus as U+2212.
  const plain = shown.replace(BLANKS, '').replace('\u2212', '-');
  // As text, a thousands dot would be read as a decimal point.
  if (ONE_DOT.test(plain) && Number(plain) !== n) return null;
  let digits = shown.replace(SEPARATORS, '');
  const plus = digits.startsWith('+');
  if (plus) digits = digits.slice(1);
  if (n !== 0 && DIGITS.test(digits) && Number(digits) === n) {
    if (digits.startsWith('0') || (plus && digits.length >= 7)) return shown;
  }
  return PLAIN.test(plain) && Number(plain) === n ? shown : null;
}

// Cells

/** What a cell lost or how its meaning changed; the page counts it for its column. */
type CellNotice =
  | 'error_cells'
  | 'loading_cells'
  | 'currency_not_read'
  | 'time_cut'
  | 'time_zone_unknown'
  | 'date_as_number'
  | 'time_as_number'
  | 'percent_as_fraction'
  | 'zeros_cut';

export interface CellText {
  text: Cell;
  /** Of a `CURRENCY` cell only; `null` when it is not clear. */
  currency?: string | null;
  notice?: CellNotice;
}

/** One cell as our text. `zone` is the time zone of the spreadsheet. */
export function sheetCell(cell: SheetCell | null | undefined, zone: string): CellText {
  const known = objectCell(cell);
  if (known === null) return { text: null };
  if (isError(known)) {
    return { text: null, notice: known.e === 'LOADING' ? 'loading_cells' : 'error_cells' };
  }
  const { v } = known;
  if (typeof v !== 'number' || !Number.isFinite(v)) return { text: cellOf(v) };
  switch (known.t) {
    case 'CURRENCY': {
      const currency = currencyOf(known.p, known.f);
      return currency === null
        ? { text: cellOf(v), currency, notice: 'currency_not_read' }
        : { text: cellOf(v), currency };
    }
    case 'PERCENT':
      // 0 % is 0 either way.
      return v === 0 ? { text: cellOf(v) } : { text: cellOf(v), notice: 'percent_as_fraction' };
    case 'DATE':
      return dateOf(v) ?? { text: cellOf(v), notice: 'date_as_number' };
    case 'DATE_TIME':
      return dateTimeOf(v, zone) ?? { text: cellOf(v), notice: 'date_as_number' };
    case 'TIME': {
      const time = timeOfDay(v);
      return time === null ? { text: cellOf(v), notice: 'time_as_number' } : { text: time };
    }
    default: {
      const kept = keptForm(v, known.f);
      if (kept !== null) return { text: cellOf(kept) };
      const zeros = typeof known.f === 'string' && LEADING_ZERO.test(known.f);
      return zeros ? { text: cellOf(v), notice: 'zeros_cut' } : { text: cellOf(v) };
    }
  }
}

// Columns

type FieldType = SourceField['type'];

/** Longer text than this, or a line break, makes a column long text. */
const SHORT_CHARS = 255;
const EMAIL_CHARS = 254;
/**
 * One address alone, without `mailto:`, a name around it or a second one. No part of the domain
 * holds a dot, so that the search stays linear.
 */
const EMAIL = /^[^\s@<>()[\]\\,;:"]+@[^\s@<>()[\]\\,;:".]+(?:\.[^\s@<>()[\]\\,;:".]+)+$/;
const URL_TEXT = /^https?:\/\/\S+$/i;
const LINE_BREAK = /[\r\n]/;
const TEXT_TYPES: ReadonlySet<FieldType> = new Set(['text', 'longText', 'email', 'url']);

/** The type of one value; `null` for a cell that says nothing about it (empty or an error). */
function typeOf(cell: unknown): FieldType | null {
  const known = objectCell(cell);
  if (known === null || isError(known)) return null;
  const { v } = known;
  const text = cellOf(v);
  if (text === null) return null;
  if (typeof v === 'boolean') return 'boolean';
  if (typeof v === 'number') {
    switch (known.t) {
      case 'CURRENCY':
        return 'money';
      case 'PERCENT':
        return 'number';
      case 'DATE':
        return dateOf(v) === null ? 'number' : 'date';
      case 'DATE_TIME':
        // Whether it is a date and time does not depend on the zone; this one costs no lookup.
        return dateTimeOf(v, 'GMT+00:00') === null ? 'number' : 'dateTime';
      case 'TIME':
        return timeOfDay(v) === null ? 'number' : 'text';
      default:
        return keptForm(v, known.f) === null ? 'number' : 'text';
    }
  }
  if (text.length > SHORT_CHARS || LINE_BREAK.test(text)) return 'longText';
  if (text.length <= EMAIL_CHARS && EMAIL.test(text)) return 'email';
  return URL_TEXT.test(text) ? 'url' : 'text';
}

/** One type for the types found in a column. */
function columnType(found: ReadonlySet<FieldType> | undefined): FieldType {
  if (found === undefined) return 'text';
  const types = [...found];
  if (types.length === 1) return types[0] as FieldType;
  // One long text among short ones makes the column long: a short type would not hold it.
  return found.has('longText') && types.every((type) => TEXT_TYPES.has(type)) ? 'longText' : 'text';
}

const field = (key: string, label: string, type: FieldType, custom = true): SourceField => ({
  key,
  column: label,
  label,
  custom,
  type,
});

/**
 * The columns of a tab from its header row and the rows below it: one field per column of the sheet,
 * a currency after each money column, the row number last.
 */
export function sheetFields(
  header: SheetRow,
  below: readonly SheetRow[],
): { fields: SourceField[]; notices: SourceNotice[] } {
  const head = rowOf(header);
  let width = 0;
  const found: (Set<FieldType> | undefined)[] = [];
  head.forEach((cell, i) => {
    if (isFilled(cell)) width = Math.max(width, i + 1);
  });
  for (const row of Array.isArray(below) ? below : []) {
    rowOf(row).forEach((cell, i) => {
      if (!isFilled(cell)) return;
      width = Math.max(width, i + 1);
      const type = typeOf(cell);
      if (type === null) return;
      found[i] ??= new Set();
      found[i].add(type);
    });
  }
  const fields: SourceField[] = [];
  // One place is kept for the row number.
  const room = SOURCE_LIMITS.fields - 1;
  let taken = 0;
  for (; taken < width; taken += 1) {
    const type = columnType(found[taken]);
    if (fields.length + (type === 'money' ? 2 : 1) > room) break;
    const letters = columnLetters(taken + 1);
    const label = headerText(head[taken]) || `column_${taken + 1}`;
    fields.push(field(letters, label, type));
    if (type === 'money') {
      fields.push(field(`${letters}:currency`, `${label}_currency`, 'currency'));
    }
  }
  fields.push(field('row_number', 'row_number', 'number', false));
  const left = width - taken;
  return { fields, notices: left > 0 ? [{ code: 'too_many_columns', count: left }] : [] };
}
