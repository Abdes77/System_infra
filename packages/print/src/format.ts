// Values formatted for paper exactly as the screen formats them (the rules of
// `packages/blocks/src/fields/format.ts` and `printValue.ts`, written again: print may not import
// blocks). No React, no DOM.

import { currencyDigits } from '@erp/money';

export interface FormatOptions {
  lang: string;
  /** IANA zone of the reader, for date-times. */
  timeZone: string;
  /** Catalog texts: the empty value and the two booleans. */
  empty: string;
  yes: string;
  no: string;
  /**
   * Catalog texts of a number of files (`records:field.files_one`, `field.files_other`), with
   * `{{count}}` where the number goes. Without them the number is printed alone.
   */
  filesOne?: string;
  filesOther?: string;
  /** Label of a referenced record. */
  label?(typeId: string, id: string): string | undefined;
  /** Name of a person. */
  person?(userId: string): string | undefined;
  /**
   * Catalog text of a person `person` has no name for; without it such a value prints as empty. The
   * id of a person is never printed.
   */
  unknownPerson?: string;
  /** Name of a company (`legalEntity`); without it a company value is its id. */
  entity?(id: string): string | undefined;
  /** Catalog text of a company `entity` does not know; without it such a value is its id. */
  unknownEntity?: string;
}

export interface FormatField {
  type: string;
  options?: { id: string; label?: Record<string, string> }[];
  targetTypeId?: string;
}

function intl<T>(make: () => T, fallback: () => T): T {
  try {
    return make();
  } catch {
    return fallback();
  }
}

/** Digits after the decimal point of a currency's minor unit (2 for EUR, 0 for JPY, 3 for KWD). */
export function minorDigits(currency: string): number {
  return currencyDigits(currency);
}

/** The decimal sign of `minorToMajor` of `@erp/blocks`: a comma where the language writes one. */
function decimalSign(lang: string): '.' | ',' {
  const sign = intl(
    () => new Intl.NumberFormat(lang).formatToParts(1.5).find((p) => p.type === 'decimal')?.value,
    () => '.',
  );
  return sign === ',' ? ',' : '.';
}

function minorToMajor(amount: number, currency: string, lang: string): string {
  const digits = minorDigits(currency);
  const sign = amount < 0 ? '-' : '';
  const s = String(Math.abs(amount)).padStart(digits + 1, '0');
  if (digits === 0) return sign + s;
  return `${sign}${s.slice(0, -digits)}${decimalSign(lang)}${s.slice(-digits)}`;
}

export function formatNumber(n: number, lang: string): string {
  return intl(
    () => new Intl.NumberFormat(lang, { maximumFractionDigits: 20 }).format(n),
    () => String(n),
  );
}

export function formatMoney(m: { amount: number; currency: string }, lang: string): string {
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

/** A date has no zone: it is the same calendar day everywhere. */
export function formatDate(d: string, lang: string): string {
  const at = new Date(`${d}T00:00:00Z`);
  if (Number.isNaN(at.getTime())) return d;
  return intl(
    () => new Intl.DateTimeFormat(lang, { dateStyle: 'medium', timeZone: 'UTC' }).format(at),
    () => d,
  );
}

/** An instant in the given zone. */
export function formatDateTime(iso: string, lang: string, timeZone: string): string {
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return iso;
  return intl(
    () =>
      new Intl.DateTimeFormat(lang, { dateStyle: 'medium', timeStyle: 'short', timeZone }).format(
        at,
      ),
    () => iso,
  );
}

function pickText(label: Record<string, string>, lang: string): string {
  const own = label[lang];
  if (own !== undefined) return own;
  const en = label.en;
  if (en !== undefined) return en;
  return Object.values(label)[0] ?? '';
}

function isMoney(v: unknown): v is { amount: number; currency: string } {
  return typeof v === 'object' && v !== null && !Array.isArray(v) && 'amount' in v;
}

/** The value as printed text; an empty value is `opts.empty`. */
export function formatValue(field: FormatField, value: unknown, opts: FormatOptions): string {
  if (value === null || value === undefined || (Array.isArray(value) && value.length === 0)) {
    return opts.empty;
  }
  const lang = opts.lang;
  const option = (id: string) => {
    const o = field.options?.find((x) => x.id === id);
    return o?.label ? pickText(o.label, lang) || id : id;
  };
  switch (field.type) {
    case 'number':
      return formatNumber(Number(value), lang);
    case 'money':
      return isMoney(value) ? formatMoney(value, lang) : opts.empty;
    case 'date':
      return formatDate(String(value), lang);
    case 'dateTime':
      return formatDateTime(String(value), lang, opts.timeZone);
    case 'boolean':
      return value === true ? opts.yes : opts.no;
    case 'choice':
      return option(String(value));
    case 'multiChoice':
      return (Array.isArray(value) ? value : []).map((id) => option(String(id))).join(', ');
    case 'reference': {
      const id = String(value);
      return (field.targetTypeId && opts.label?.(field.targetTypeId, id)) || id;
    }
    case 'user':
      return opts.person?.(String(value)) || (opts.unknownPerson ?? opts.empty);
    case 'legalEntity': {
      // As `entityText` of the screen's formatter.
      const id = String(value);
      return opts.entity ? opts.entity(id) || (opts.unknownEntity ?? id) : id;
    }
    case 'orgUnit':
      // The unit's id, as a user without a name lookup (part 12, 2.6).
      return String(value);
    case 'multiReference': {
      // The labels of the records that were loaded; an id without a label shows nothing.
      const target = field.targetTypeId;
      const labels = (Array.isArray(value) ? value : [])
        .map((id) => (target ? opts.label?.(target, String(id)) : undefined))
        .filter((l): l is string => l !== undefined && l !== '');
      return labels.length === 0 ? opts.empty : labels.join(', ');
    }
    case 'attachment': {
      const count = Array.isArray(value) ? value.length : 0;
      const template = (count === 1 ? opts.filesOne : opts.filesOther) ?? '{{count}}';
      return template.replace('{{count}}', formatNumber(count, lang));
    }
    default:
      return String(value);
  }
}
