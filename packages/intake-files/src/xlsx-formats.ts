// What a number of a workbook means (TIMPR-DETAILS.md, D3): its number format says whether it is a
// day, a time or a length of time, and its serial gives the text.
import { isDateFormat, TOKEN_DURATION, tokenize } from 'numfmt';
import { numberText, ownText } from './cells.ts';
import type { XmlEvents } from './xml.ts';

/** `elapsed` is a total of hours, minutes or seconds: `[h]:mm` of 27.5 hours is 27:30. */
export type NumberKind = 'number' | 'date' | 'elapsed';

/** Excel takes 255 characters and allows some 250 formats of numbers and 65,490 of cells. */
const LONGEST_CODE = 255;
const MOST_CODES = 5_000;
const MOST_FORMATS = 100_000;

/** Formats a workbook uses by number alone: of all languages, of East Asia (27 to 58) and of Thai. */
function builtIn(id: number): NumberKind {
  if (id === 46 || id === 79) return 'elapsed';
  const isIn = (from: number, to: number) => id >= from && id <= to;
  return isIn(14, 22) || isIn(27, 36) || isIn(45, 47) || isIn(50, 58) || isIn(71, 81)
    ? 'date'
    : 'number';
}

function kindOfCode(code: string): NumberKind {
  if (!isDateFormat(code)) return 'number';
  return tokenize(code).some(({ type }) => type === TOKEN_DURATION) ? 'elapsed' : 'date';
}

/** The number formats of `xl/styles.xml`, from its events. */
export class NumberFormats implements XmlEvents {
  /** The workbook's own codes by number. */
  readonly #codes = new Map<number, string>();
  /** Formats read, also those of a number that has one: 10 million of one number took 6.7 s. */
  #read = 0;
  /** The number of the format of each cell style, and of the styles these build on. */
  readonly #cells: number[] = [];
  readonly #bases: number[] = [];
  readonly #kinds = new Map<string, NumberKind>();
  /** The numbers whose code is longer than Excel takes and was not kept. */
  readonly #tooLong = new Set<number>();

  open(name: string, parent: string, attribute: (name: string) => string | undefined): void {
    if (name === 'numFmt' && parent === 'numFmts' && this.#read < MOST_FORMATS) {
      this.#read++;
      const code = attribute('formatCode') ?? '';
      const id = Number(attribute('numFmtId'));
      // One that is too long is no date, like the empty one, and is not kept.
      const isLong = code.length > LONGEST_CODE;
      if (isLong) this.#tooLong.add(id);
      else this.#tooLong.delete(id);
      this.#codes.set(id, isLong ? '' : ownText(code));
    }
    if (name !== 'xf') return;
    const list = parent === 'cellXfs' ? this.#cells : this.#bases;
    if (list.length >= MOST_FORMATS || (parent !== 'cellXfs' && parent !== 'cellStyleXfs')) return;
    const id = attribute('numFmtId') ?? this.#bases[Number(attribute('xfId'))] ?? 0;
    list.push(Number(id));
  }

  /** Whether the format of the style `s` has a code that was not kept for its length. */
  isTooLong(style: number): boolean {
    return this.#tooLong.has(this.#cells[style] as number);
  }

  /** The workbook's own code of the format of a cell with the style `s`, when it has one. */
  codeOf(style: number): string | undefined {
    const id = this.#cells[style];
    return id === undefined ? undefined : this.#codes.get(id);
  }

  /** The kind of a number in a cell with the style `s`; one that does not exist is no date. */
  kindOf(style: string | undefined): NumberKind {
    const id = style === undefined ? undefined : this.#cells[Number(style)];
    if (id === undefined) return 'number';
    const code = this.#codes.get(id);
    if (code === undefined) return builtIn(id);
    let kind = this.#kinds.get(code);
    if (!kind) {
      if (this.#kinds.size >= MOST_CODES) return 'number';
      kind = kindOfCode(code);
      this.#kinds.set(code, kind);
    }
    return kind;
  }
}

const DAY = 86_400;
const LAST_YEAR = 9_999;

/** `HH:mm:ss`, with more digits of hours when there are more. */
function clock(seconds: number): string {
  const two = (n: number) => String(n).padStart(2, '0');
  return `${two(Math.floor(seconds / 3_600))}:${two(Math.floor(seconds / 60) % 60)}:${two(seconds % 60)}`;
}

/** The first moment of the day of a serial, or `null` for one that is no day. */
function dayOf(serial: number, is1904: boolean): number | null {
  const day = Math.floor(serial);
  if (is1904) return Date.UTC(1904, 0, 1 + day);
  // In the 1900 system 60 is 29 February 1900, which never was.
  return day === 60 ? null : Date.UTC(1899, 11, day < 60 ? 31 + day : 30 + day);
}

/** The text of a number, or `null` for one no double can hold. */
export function serialText(serial: number, kind: NumberKind, is1904: boolean): string | null {
  if (kind === 'elapsed') {
    const total = Math.round(Math.abs(serial) * DAY);
    if (Number.isSafeInteger(total)) return `${serial < 0 && total ? '-' : ''}${clock(total)}`;
  }
  if (kind === 'date' && serial >= 0) {
    // Half a second before midnight stays on its day, since there is none to round to.
    if (serial < 1) return clock(Math.min(Math.round(serial * DAY), DAY - 1));
    const day = dayOf(serial, is1904);
    const time = Math.round((serial % 1) * DAY) * 1_000;
    const date = new Date(day === null ? Number.NaN : day + time);
    if (date.getUTCFullYear() <= LAST_YEAR)
      return date.toISOString().slice(0, Number.isInteger(serial) ? 10 : 19);
  }
  return numberText(serial);
}

/**
 * The text of a date a workbook of the strict standard writes as ISO 8601 (`t="d"`): a day, a time
 * or both, rounded to the second. A day at midnight is that day alone, unless a zone was given.
 */
export function isoText(text: string): string | null {
  const [, date, time, zone = ''] =
    /^(\d{4}-\d\d-\d\d)?(?:(?:^|T)(\d\d:\d\d(?::\d\d(?:\.\d+)?)?)(Z|[+-]\d\d:\d\d)?)?$/.exec(
      text.trim(),
    ) ?? [];
  if (!date && !time) return null;
  const exact = Date.parse(`${date ?? '1970-01-01'}T${time ?? '00:00'}Z`);
  // `Date.parse` takes 30 February for 1 March.
  if (Number.isNaN(exact) || (date && new Date(exact).getUTCDate() !== Number(date.slice(8))))
    return null;
  const rounded = Math.round(exact / 1_000);
  if (!date) return clock(Math.min(rounded, DAY - 1)) + zone;
  const whole = new Date(rounded * 1_000).toISOString();
  if (whole.length > 24) return null;
  return exact % (DAY * 1_000) === 0 && !zone ? whole.slice(0, 10) : whole.slice(0, 19) + zone;
}
