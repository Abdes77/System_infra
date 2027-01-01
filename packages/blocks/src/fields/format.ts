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

/** Field types whose stored value is an id: nothing is ever called by such a value. */
const HOLDS_ID = new Set<string>(['reference', 'user', 'orgUnit', 'legalEntity']);

/** Whether the stored value of a field of this type may stand as a title; an id may not. */
export const namesThings = (type: string): boolean => !HOLDS_ID.has(type);

/** Digits after the decimal point of a currency's minor unit (2 for EUR, 0 for JPY, 3 for KWD). */
export function minorDigits(currency: string): number {
  // The table of `@erp/money` (design part 14, D6), not `Intl`: browser and server agree whatever
  // a browser's `Intl` says.
  return currencyDigits(currency);
}

/**
 * The sign the language writes before the decimals. A language with a sign of its own (the Arabic
 * one) is typed with a point here, as the fields take the digits 0 to 9 only.
 */
export function decimalSign(lang: string): '.' | ',' {
  const sign = intl(
    () => new Intl.NumberFormat(lang).formatToParts(1.5).find((p) => p.type === 'decimal')?.value,
    () => '.',
  );
  return sign === ',' ? ',' : '.';
}

/**
 * 1234 EUR becomes "12.34", or "12,34" where the language's decimal sign is a comma; always exact,
 * no floating-point arithmetic. `majorToMinor` of the same language reads it back.
 */
export function minorToMajor(amount: number, currency: string, lang: string): string {
  const digits = minorDigits(currency);
  const sign = amount < 0 ? '-' : '';
  const s = String(Math.abs(amount)).padStart(digits + 1, '0');
  if (digits === 0) return sign + s;
  return `${sign}${s.slice(0, -digits)}${decimalSign(lang)}${s.slice(-digits)}`;
}

/** One to three digits, a sign, three digits: how a thousand is separated; a currency may follow. */
const MAYBE_THOUSANDS = /^-?[1-9]\d{0,2}([.,])\d{3}(?:\s*[A-Za-z]{3})?$/;

/**
 * True for an amount with two readings a thousand times apart: "2,500" in a language whose decimal
 * sign is the point, "2.500" in one whose decimal sign is the comma. By the language the sign
 * separates thousands, by habit (a number pad, a pasted text) it may stand before the decimals.
 * With the language's own decimal sign there is one reading.
 */
export function hasTwoReadings(text: string, lang: string): boolean {
  const sign = MAYBE_THOUSANDS.exec(text.trim())?.[1];
  return sign !== undefined && sign !== decimalSign(lang);
}

/**
 * "12.34" becomes 1234, and so does "12,34". Returns `null` for an empty text, `NaN` for text that
 * is not a decimal number or has more decimals than the currency's minor unit (the model then
 * refuses it), and `NaN` for a text with two readings in the person's language (`hasTwoReadings`):
 * a currency whose minor unit has three digits would take it a thousand times too small.
 */
export function majorToMinor(text: string, currency: string, lang: string): number | null {
  const typed = text.trim();
  if (typed === '') return null;
  if (hasTwoReadings(typed, lang)) return Number.NaN;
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

/** A rule tree of a filter or condition editor, as far as `moneyWithTwoReadings` reads it. */
interface RuleTree {
  rules: ReadonlyArray<{ field: string; operator?: string; value?: unknown } | RuleTree | string>;
}

/** Whether a rule on a money field holds an amount with two readings: the editor leaves it out. */
export function moneyWithTwoReadings(
  tree: RuleTree,
  fields: ReadonlyArray<{ id: string; type: string }>,
  lang: string,
): boolean {
  const money = new Set(fields.filter((f) => f.type === 'money').map((f) => f.id));
  const found = (t: RuleTree): boolean =>
    t.rules.some((r) => {
      if (typeof r === 'string') return false;
      if ('rules' in r) return found(r);
      // "Is empty" reads no value, whatever the rule still holds; "is one of" reads several.
      if (!money.has(r.field) || r.operator === 'empty' || r.operator === 'notEmpty') return false;
      return [r.value].flat().some((v) => typeof v === 'string' && hasTwoReadings(v, lang));
    });
  return found(tree);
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
    () => `${minorToMajor(m.amount, m.currency, lang)} ${m.currency}`,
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
