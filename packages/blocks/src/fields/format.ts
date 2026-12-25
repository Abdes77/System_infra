// Pure conversions between stored values and what a person types or reads. No React here.
import { currencyDigits } from '@erp/money';
import type { FieldDef, Money, FieldValue as StoredValue } from '@erp/records/model';

/** The field as a widget needs it: a `FieldDef` plus the parts of a resolved field it shows. */
export type WidgetField = Omit<FieldDef, 'options'> & {
  name?: Readonly<Record<string, string>>;
  /** True when the user may not change the field: `FieldInput` then renders `FieldValue`. */
  readonly?: boolean;
  options?: Array<{ id: string; label?: Readonly<Record<string, string>> }>;
};

/** Digits after the decimal point of a currency's minor unit (2 for EUR, 0 for JPY, 3 for KWD). */
export function minorDigits(currency: string): number {
  // The table of `@erp/money` (design part 14, D6), not `Intl`: browser and server agree whatever
  // a browser's `Intl` says.
  return currencyDigits(currency);
}

/** 1234 EUR becomes "12.34"; always exact, no floating-point arithmetic. */
export function minorToMajor(amount: number, currency: string): string {
  const digits = minorDigits(currency);
  const sign = amount < 0 ? '-' : '';
  const s = String(Math.abs(amount)).padStart(digits + 1, '0');
  if (digits === 0) return sign + s;
  return `${sign}${s.slice(0, -digits)}.${s.slice(-digits)}`;
}

/** "2,500": two and a half with a decimal comma, or 2500 with a comma between the thousands. */
const MAYBE_THOUSANDS = /^-?[1-9]\d{0,2},\d{3}$/;

/**
 * "12.34" becomes 1234; a comma is the decimal one too. Returns `null` for an empty text, `NaN` for
 * text that is not a decimal number or has more decimals than the currency's minor unit (the model
 * then refuses it). `NaN` also for a text like "2,500" in a currency whose minor unit has three
 * digits or more: only there would it be read, a thousand times too small for a person who
 * separates thousands with a comma. The person's language does not settle it (nobody says here
 * which one a text was typed in), so they are asked to write it another way: "2.5" or "2500". The
 * point is the decimal one always, as the field itself shows an amount.
 */
export function majorToMinor(text: string, currency: string): number | null {
  const typed = text.trim();
  if (typed === '') return null;
  if (MAYBE_THOUSANDS.test(typed)) return Number.NaN;
  const s = typed.replace(',', '.');
  const m = /^(-?)(\d*)(?:\.(\d*))?$/.exec(s);
  if (!m || (m[2] === '' && (m[3] ?? '') === '')) return Number.NaN;
  const digits = minorDigits(currency);
  const frac = m[3] ?? '';
  if (frac.length > digits) return Number.NaN;
  const n = Number(`${m[2] || '0'}${frac.padEnd(digits, '0')}`);
  const out = m[1] === '-' ? -n : n;
  return out === 0 ? 0 : out;
}

/** An ISO instant as the `YYYY-MM-DDTHH:mm` a `datetime-local` input takes, in the browser zone. */
export function instantToLocalInput(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const p = (n: number, w = 2) => String(n).padStart(w, '0');
  return `${p(d.getFullYear(), 4)}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

/** What a `datetime-local` input holds (browser zone) as the stored UTC instant; empty gives null. */
export function localInputToInstant(local: string): string | null {
  if (local.trim() === '') return null;
  const d = new Date(local);
  // An invalid text is handed on as it is so the model reports `invalid_format`.
  return Number.isNaN(d.getTime()) ? local : d.toISOString();
}

function intl<T>(make: () => T, fallback: () => T): T {
  try {
    return make();
  } catch {
    return fallback();
  }
}

export function formatNumber(n: number, lang: string): string {
  return intl(
    () => new Intl.NumberFormat(lang, { maximumFractionDigits: 20 }).format(n),
    () => String(n),
  );
}

export function formatMoney(m: Money, lang: string): string {
  const digits = minorDigits(m.currency);
  const major = m.amount / 10 ** digits;
  return intl(
    () =>
      // The digits are the platform's: a browser's own can differ and would drop some or add some.
      new Intl.NumberFormat(lang, {
        style: 'currency',
        currency: m.currency,
        minimumFractionDigits: digits,
        maximumFractionDigits: digits,
      }).format(major),
    () => `${minorToMajor(m.amount, m.currency)} ${m.currency}`,
  );
}

/** A date has no zone: it is shown as the same calendar day everywhere. */
export function formatDate(d: string, lang: string): string {
  const at = new Date(`${d}T00:00:00Z`);
  if (Number.isNaN(at.getTime())) return d;
  return intl(
    () => new Intl.DateTimeFormat(lang, { dateStyle: 'medium', timeZone: 'UTC' }).format(at),
    () => d,
  );
}

/** An instant is shown in the browser's zone. */
export function formatDateTime(iso: string, lang: string): string {
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return iso;
  return intl(
    () => new Intl.DateTimeFormat(lang, { dateStyle: 'medium', timeStyle: 'short' }).format(at),
    () => iso,
  );
}

/** The `records` catalog key of "n files": `field.files_one` for one file, else `field.files_other`. */
export function filesKey(count: number): string {
  return count === 1 ? 'field.files_one' : 'field.files_other';
}

/** The catalog text of a number of files (an `attachment` value) with its `{{count}}` filled in. */
export function filesText(template: string, count: number, lang: string): string {
  return template.replace('{{count}}', formatNumber(count, lang));
}

/**
 * The text of a `legalEntity` value on paper: the company's name by `lookup`; `unknown()` when a
 * lookup is given and does not know the id; the id itself when the caller gave no lookup.
 */
export function entityText(
  id: string,
  lookup: ((id: string) => string | undefined) | undefined,
  unknown: () => string,
): string {
  return lookup ? lookup(id) || unknown() : id;
}

export function sameValue(a: StoredValue | null | undefined, b: StoredValue | null | undefined) {
  return JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
}
