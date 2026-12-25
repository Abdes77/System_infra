// What a person typed (the draft) and the value it stands for. No React here.
import {
  type CurrencyDigits,
  type DurationField,
  isKnownField,
  type KnownField,
  type SettingFieldDescription,
  type SettingProblem,
} from './types';

export type DurationUnit = 'seconds' | 'minutes' | 'hours' | 'days';
export const DURATION_UNITS: readonly DurationUnit[] = ['seconds', 'minutes', 'hours', 'days'];
const SECONDS: Record<DurationUnit, number> = { seconds: 1, minutes: 60, hours: 3600, days: 86400 };

export interface NullableDraft {
  none: boolean;
  inner: unknown;
}
export interface MoneyDraft {
  amount: string;
  currency: string;
}
export interface DurationDraft {
  amount: string;
  unit: DurationUnit;
}

export type ReadResult =
  | { readonly ok: true; readonly value: unknown }
  | { readonly ok: false; readonly problems: SettingProblem[] };

const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max);
const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** The value a new list entry starts with: the right shape, not necessarily valid. */
export function blankOf(field: SettingFieldDescription): unknown {
  if (!isKnownField(field)) return null;
  switch (field.kind) {
    case 'boolean':
      return false;
    case 'text':
      return '';
    case 'number':
    case 'duration':
      return clamp(0, field.min, field.max);
    case 'choice':
      return field.multiple ? [] : (field.options[0]?.value ?? '');
    case 'list':
      return [];
    case 'object':
      return Object.fromEntries(field.properties.map((p) => [p.name, blankOf(p.field)]));
    case 'nullable':
      return null;
    case 'money':
      return {
        amount: clamp(0, field.min ?? 0, field.max ?? Number.MAX_SAFE_INTEGER),
        currency: field.currencies?.[0] ?? '',
      };
    case 'time':
      return '00:00';
  }
}

/** Minor units as major units, exact: 1234 with two digits is "12.34". */
function toMajor(amount: number, digits: number): string {
  const sign = amount < 0 ? '-' : '';
  const s = String(Math.abs(amount)).padStart(digits + 1, '0');
  return digits === 0 ? sign + s : `${sign}${s.slice(0, -digits)}.${s.slice(-digits)}`;
}

function durationDraft(seconds: number): DurationDraft {
  const unit =
    [...DURATION_UNITS].reverse().find((u) => seconds !== 0 && seconds % SECONDS[u] === 0) ??
    'seconds';
  return { amount: String(seconds / SECONDS[unit]), unit };
}

/** The draft that shows a value. A value of another shape shows as the blank one. */
export function draftOf(
  field: SettingFieldDescription,
  value: unknown,
  currencyDigits: CurrencyDigits,
): unknown {
  if (!isKnownField(field)) return value;
  const inner = (f: SettingFieldDescription, v: unknown) => draftOf(f, v, currencyDigits);
  const text = (v: unknown) => (typeof v === 'string' ? v : '');
  switch (field.kind) {
    case 'boolean':
      return value === true;
    case 'text':
    case 'time':
      return text(value);
    case 'number':
      return typeof value === 'number' ? String(value) : '';
    case 'choice':
      if (!field.multiple) return text(value);
      return Array.isArray(value) ? value.filter((v) => typeof v === 'string') : [];
    case 'list':
      return Array.isArray(value) ? value.map((v) => inner(field.item, v)) : [];
    case 'object': {
      const source = isRecord(value) ? value : (blankOf(field) as Record<string, unknown>);
      return Object.fromEntries(
        field.properties.map((p) => [p.name, inner(p.field, source[p.name])]),
      );
    }
    case 'nullable': {
      const none = value === null || value === undefined;
      return { none, inner: inner(field.inner, none ? blankOf(field.inner) : value) };
    }
    case 'money': {
      const money = isRecord(value) ? value : {};
      const currency = text(money.currency);
      // Without a currency the digits are unknown: an amount shown would be read back as another.
      const amount =
        typeof money.amount === 'number' && currency !== ''
          ? toMajor(money.amount, currencyDigits(currency.toUpperCase()))
          : '';
      return { amount, currency };
    }
    case 'duration':
      return typeof value === 'number' ? durationDraft(value) : { amount: '', unit: 'seconds' };
  }
}

const fail = (code: string, ...path: (string | number)[]): ReadResult => ({
  ok: false,
  problems: [{ path, code }],
});
const done = (value: unknown): ReadResult => ({ ok: true, value });
const zeroless = (n: number) => (n === 0 ? 0 : n);

const NUMBER = /^-?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?$/;
const WHOLE = /^-?\d+$/;
/** "1,000" is a thousand to one reader and one to another. */
const GROUPED = /^-?[1-9]\d{0,2},\d{3}$/;

/** Typed text with a point as its decimal mark; empty when the mark could group thousands. */
function pointed(typed: string): string {
  const s = typed.trim();
  return GROUPED.test(s) ? '' : s.replace(',', '.');
}

function readNumber(typed: string, integer: boolean): ReadResult {
  const s = pointed(typed);
  // A whole number has no decimal mark at all: "1.000" is not read as one.
  const n = (integer ? WHOLE : NUMBER).test(s) ? Number(s) : Number.NaN;
  if (!Number.isFinite(n)) return fail('invalid_type');
  if (integer && !Number.isSafeInteger(n)) return fail(n > 0 ? 'too_big' : 'too_small');
  return done(zeroless(n));
}

/** A typed decimal times `factor` as a whole number, without floating-point arithmetic. */
function scaled(typed: string, factor: bigint): bigint | 'unreadable' | 'fraction' {
  const m = /^(-?)(\d*)(?:\.(\d*))?$/.exec(pointed(typed));
  if (!m) return 'unreadable';
  const [, sign, whole = '', fraction = ''] = m;
  if (whole === '' && fraction === '') return 'unreadable';
  const scale = 10n ** BigInt(fraction.length);
  const product = BigInt(`${whole || '0'}${fraction}`) * factor;
  if (product % scale !== 0n) return 'fraction';
  return (sign === '-' ? -1n : 1n) * (product / scale);
}

function safe(n: bigint): ReadResult {
  if (n > BigInt(Number.MAX_SAFE_INTEGER)) return fail('too_big');
  if (n < BigInt(Number.MIN_SAFE_INTEGER)) return fail('too_small');
  return done(Number(n));
}

function readDuration(field: DurationField, draft: DurationDraft): ReadResult {
  const n = scaled(draft.amount, BigInt(SECONDS[draft.unit]));
  if (n === 'unreadable') return fail('invalid_type');
  if (n === 'fraction') return fail('invalid_value');
  // No length of time is negative, whatever the limits say.
  if (n < 0n && field.min >= 0) return fail('too_small');
  return safe(n);
}

function readMoney(
  field: Extract<KnownField, { kind: 'money' }>,
  draft: MoneyDraft,
  currencyDigits: CurrencyDigits,
): ReadResult {
  const currency = draft.currency.trim().toUpperCase();
  const known = field.currencies === null || field.currencies.includes(currency);
  // Without a currency the amount cannot be read: its digits are unknown.
  if (!/^[A-Z]{3}$/.test(currency) || !known) return fail('currency', 'currency');
  if (draft.amount.trim() === '') return fail('invalid_type', 'amount');
  const digits = currencyDigits(currency);
  const [, fraction = ''] = draft.amount.trim().replace(',', '.').split('.');
  if (fraction.length > digits) return fail('invalid_value', 'amount');
  const n = scaled(draft.amount, 10n ** BigInt(digits));
  if (typeof n !== 'bigint') return fail('invalid_value', 'amount');
  const amount = safe(n);
  if (!amount.ok) return fail(amount.problems[0]?.code ?? 'invalid_value', 'amount');
  return done({ amount: amount.value, currency });
}

/** The value a draft stands for. What cannot be read is a problem at its path, never a guess. */
// biome-ignore lint/suspicious/noShadowRestrictedNames: the name the step's interface gives.
export function valueOf(
  field: SettingFieldDescription,
  draft: unknown,
  currencyDigits: CurrencyDigits,
): ReadResult {
  if (!isKnownField(field)) return done(draft);
  const problems: SettingProblem[] = [];
  const inner = (f: SettingFieldDescription, d: unknown, at: string | number) => {
    const result = valueOf(f, d, currencyDigits);
    if (result.ok) return result.value;
    for (const p of result.problems) problems.push({ path: [at, ...p.path], code: p.code });
    return undefined;
  };
  const all = (value: unknown): ReadResult =>
    problems.length === 0 ? done(value) : { ok: false, problems };

  switch (field.kind) {
    case 'boolean':
    case 'text':
      return done(draft);
    case 'number':
      return readNumber(draft as string, field.integer);
    case 'time':
      return /^([01]\d|2[0-3]):[0-5]\d$/.test(draft as string)
        ? done(draft)
        : fail('invalid_format');
    case 'choice': {
      const allowed = new Set(field.options.map((o) => o.value));
      if (!field.multiple)
        return allowed.has(draft as string) ? done(draft) : fail('invalid_value');
      (draft as string[]).forEach((v, index) => {
        if (!allowed.has(v)) problems.push({ path: [index], code: 'invalid_value' });
      });
      return all(draft);
    }
    case 'list':
      return all((draft as unknown[]).map((d, index) => inner(field.item, d, index)));
    case 'object': {
      const source = draft as Record<string, unknown>;
      return all(
        Object.fromEntries(
          field.properties.map((p) => [p.name, inner(p.field, source[p.name], p.name)]),
        ),
      );
    }
    case 'nullable': {
      const { none, inner: value } = draft as NullableDraft;
      return none ? done(null) : valueOf(field.inner, value, currencyDigits);
    }
    case 'money':
      return readMoney(field, draft as MoneyDraft, currencyDigits);
    case 'duration':
      return readDuration(field, draft as DurationDraft);
  }
}

/**
 * A path with its list places as numbers. The server words a path as one text (`value.0.user`), so
 * a place arrives as "0"; no property name starts with a digit.
 */
export const placesOf = (path: readonly (string | number)[]): (string | number)[] =>
  path.map((part) => (typeof part === 'string' && /^\d+$/.test(part) ? Number(part) : part));

/** Whether a problem's path names a place that is drawn. */
export function fits(
  field: SettingFieldDescription,
  draft: unknown,
  path: readonly (string | number)[],
): boolean {
  if (path.length === 0) return true;
  if (!isKnownField(field)) return false;
  const [head, ...rest] = path;
  switch (field.kind) {
    case 'list': {
      const entries = draft as unknown[];
      return (
        typeof head === 'number' && head < entries.length && fits(field.item, entries[head], rest)
      );
    }
    case 'object': {
      const property = field.properties.find((p) => p.name === head);
      return (
        property !== undefined &&
        fits(property.field, (draft as Record<string, unknown>)[property.name], rest)
      );
    }
    case 'nullable': {
      const { none, inner } = draft as NullableDraft;
      return !none && fits(field.inner, inner, path);
    }
    case 'money':
      return rest.length === 0 && (head === 'amount' || head === 'currency');
    case 'choice':
      return field.multiple && rest.length === 0 && typeof head === 'number';
    default:
      return false;
  }
}
