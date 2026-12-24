// What the sections of the currencies page share: the text of a refusal by its code, the names of
// currencies and days in the reader's language, and the look of a native select.
import { issuesOf } from '../parts/problem';

/** A native select styled like `Input`. */
export const SELECT_CLASS =
  'h-9 w-full min-w-0 rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 aria-invalid:border-destructive dark:bg-input/30';

/** The heading of a section of the page. */
export const SECTION_TITLE = 'text-base font-bold';
export const SECTION_HELP = 'text-[13px] text-muted-foreground';

const GENERAL = 'rates.errors.general';

const LIST_CODES = ['too_many', 'unknown_currency', 'duplicate'];

/** The text of a refused change of the currency list. */
export function listErrorKey(error: unknown): string {
  const code = issuesOf(error)[0]?.code;
  return code && LIST_CODES.includes(code) ? `currencies.errors.${code}` : GENERAL;
}

export type RateField = 'base' | 'quote' | 'day' | 'rate' | 'note';

/** The codes a field of a rate can be refused with. */
const FIELD_CODES: Record<RateField, readonly string[]> = {
  base: ['unknown_currency'],
  quote: ['unknown_currency', 'same_currency'],
  day: ['invalid_day'],
  rate: ['invalid_rate'],
  note: ['too_long', 'invalid_value'],
};

export const rateErrorKey = (code: string): string => `rates.errors.${code}`;

/** The refusals of a rate: at their fields, and what belongs to no field. */
export function rateRefusal(error: unknown): {
  fields: Partial<Record<RateField, string>>;
  general: string | null;
} {
  const fields: Partial<Record<RateField, string>> = {};
  let general: string | null = null;
  for (const { path, code } of issuesOf(error)) {
    if (FIELD_CODES[path as RateField]?.includes(code)) {
      fields[path as RateField] = rateErrorKey(code);
    } else {
      general = code === 'invalid_value' ? rateErrorKey(code) : GENERAL;
    }
  }
  // Anything else that failed (another code, no answer at all) has the general text.
  if (general === null && Object.keys(fields).length === 0) general = GENERAL;
  return { fields, general };
}

/** Whether the server refused the cursor of a next page. */
export const cursorRefused = (error: unknown): boolean =>
  issuesOf(error).some((i) => i.code === 'invalid_cursor');

/** The name of a currency; the code itself when there is none. */
export function currencyName(code: string, lang: string): string {
  try {
    return new Intl.DisplayNames(lang, { type: 'currency' }).of(code) ?? code;
  } catch {
    return code;
  }
}

/** A day `YYYY-MM-DD` in the reader's language. */
export function dayText(day: string, lang: string): string {
  const time = Date.parse(`${day}T00:00:00.000Z`);
  if (Number.isNaN(time)) return day;
  return new Intl.DateTimeFormat(lang, { dateStyle: 'medium', timeZone: 'UTC' }).format(time);
}
