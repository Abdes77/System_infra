// Value validation and normalization (docs/contracts/records.md §2.2, §2.3). Pure: the same code
// runs in the browser and on the server.
import type { ValidationIssue } from '@erp/db';
import type {
  FieldDef,
  FieldValue,
  NormalizeResult,
  RecordTypeDef,
  ValueIssueCode,
  ValuesPatch,
  ValuesResult,
} from '../contract.ts';

const MAX_SAFE = Number.MAX_SAFE_INTEGER;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const DATE_TIME_RE =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?(Z|[+-]\d{2}:\d{2})$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_RE = /^\+?[0-9]{3,15}$/;
const CURRENCY_RE = /^[A-Z]{3}$/;
/** The most entries of a list of ids (records.md §2.2). */
const MAX_IDS: Readonly<Record<string, number>> = { multiReference: 100, attachment: 20 };

const ok = (value: FieldValue | null): NormalizeResult => ({ ok: true, value });
const refuse = (code: ValueIssueCode): NormalizeResult => ({ ok: false, code });

/** Types whose input is a string. */
const STRING_TYPES = new Set([
  'text',
  'longText',
  'date',
  'dateTime',
  'choice',
  'reference',
  'user',
  'orgUnit',
  'legalEntity',
  'email',
  'phone',
  'url',
]);

/** Whether the parts are a day of the calendar, which has no year 0000 (nor has PostgreSQL). */
function realDay(y: number, m: number, d: number): boolean {
  if (y < 1 || m < 1 || m > 12 || d < 1) return false;
  const probe = new Date(0);
  probe.setUTCFullYear(y, m - 1, d);
  return probe.getUTCFullYear() === y && probe.getUTCMonth() === m - 1 && probe.getUTCDate() === d;
}

function normalizeDate(text: string): NormalizeResult {
  const m = DATE_RE.exec(text);
  if (!m) return refuse('invalid_format');
  return realDay(Number(m[1]), Number(m[2]), Number(m[3])) ? ok(text) : refuse('invalid_format');
}

function normalizeDateTime(text: string): NormalizeResult {
  const m = DATE_TIME_RE.exec(text);
  if (!m) return refuse('invalid_format');
  const [y, mo, d, h, mi] = [m[1], m[2], m[3], m[4], m[5]].map(Number) as [
    number,
    number,
    number,
    number,
    number,
  ];
  const s = Number(m[6] ?? 0);
  const ms = Number((m[7] ?? '').padEnd(3, '0') || 0);
  if (!realDay(y, mo, d) || h > 23 || mi > 59 || s > 59) return refuse('invalid_format');
  let offset = 0;
  const zone = m[8] as string;
  if (zone !== 'Z') {
    const oh = Number(zone.slice(1, 3));
    const om = Number(zone.slice(4, 6));
    if (oh > 23 || om > 59) return refuse('invalid_format');
    offset = (oh * 60 + om) * (zone.startsWith('-') ? -1 : 1);
  }
  const at = new Date(0);
  at.setUTCFullYear(y, mo - 1, d);
  at.setUTCHours(h, mi, s, ms);
  const instant = new Date(at.getTime() - offset * 60000);
  if (Number.isNaN(instant.getTime())) return refuse('invalid_format');
  const iso = instant.toISOString();
  // Years outside 0000..9999 have no `YYYY-` form; an offset can also lead into the year 0000.
  return /^(?!0000)\d{4}-/.test(iso) ? ok(iso) : refuse('invalid_format');
}

function normalizeString(field: FieldDef, input: string): NormalizeResult {
  if (field.type === 'longText') {
    if (input.trim() === '') return ok(null);
    return input.length > 20000 ? refuse('too_long') : ok(input);
  }
  const text = input.trim();
  if (text === '') return ok(null);
  switch (field.type) {
    case 'text':
      if (text.length > 500) return refuse('too_long');
      return /[\r\n]/.test(text) ? refuse('invalid_format') : ok(text);
    case 'date':
      return normalizeDate(text);
    case 'dateTime':
      return normalizeDateTime(text);
    case 'choice':
      return (field.options ?? []).some((o) => o.id === text) ? ok(text) : refuse('unknown_option');
    case 'reference':
    case 'user':
    case 'orgUnit':
    case 'legalEntity': {
      const id = text.toLowerCase();
      return UUID_RE.test(id) ? ok(id) : refuse('invalid_format');
    }
    case 'email':
      if (text.length > 254) return refuse('too_long');
      return EMAIL_RE.test(text) ? ok(text.toLowerCase()) : refuse('invalid_format');
    case 'phone': {
      const digits = text.replace(/[\s().-]/g, '');
      return PHONE_RE.test(digits) ? ok(digits) : refuse('invalid_format');
    }
    case 'url': {
      if (text.length > 2000) return refuse('too_long');
      try {
        const { protocol } = new URL(text);
        return protocol === 'http:' || protocol === 'https:' ? ok(text) : refuse('invalid_format');
      } catch {
        return refuse('invalid_format');
      }
    }
    default:
      return refuse('invalid_type');
  }
}

/**
 * `multiReference` (record ids) and `attachment` (file ids): an array of UUIDs, stored lower-case,
 * each once, in the given order; an empty array is no value.
 */
function normalizeIds(input: unknown, max: number): NormalizeResult {
  if (!Array.isArray(input) || input.some((x) => typeof x !== 'string')) {
    return refuse('invalid_type');
  }
  const ids: string[] = [];
  for (const raw of input as string[]) {
    const id = raw.trim().toLowerCase();
    if (!UUID_RE.test(id)) return refuse('invalid_format');
    if (!ids.includes(id)) ids.push(id);
  }
  if (ids.length > max) return refuse('too_long');
  return ok(ids.length === 0 ? null : ids);
}

/** records.md §2.2: one value in its stored form, `null` for no value, or why it is refused. */
export function normalizeValue(field: FieldDef, input: unknown): NormalizeResult {
  if (input === null || input === undefined) return ok(null);
  if (STRING_TYPES.has(field.type)) {
    if (typeof input !== 'string') return refuse('invalid_type');
    return normalizeString(field, input);
  }
  switch (field.type) {
    case 'number':
      if (typeof input !== 'number' || !Number.isFinite(input)) return refuse('invalid_type');
      if (Math.abs(input) > MAX_SAFE) return refuse('out_of_range');
      return ok(input === 0 ? 0 : input);
    case 'money': {
      if (typeof input !== 'object' || Array.isArray(input)) return refuse('invalid_type');
      const { amount, currency } = input as { amount?: unknown; currency?: unknown };
      if (typeof amount !== 'number' || typeof currency !== 'string') return refuse('invalid_type');
      if (!Number.isSafeInteger(amount) || !CURRENCY_RE.test(currency)) {
        return refuse('invalid_format');
      }
      return ok({ amount: amount === 0 ? 0 : amount, currency });
    }
    case 'boolean':
      return typeof input === 'boolean' ? ok(input) : refuse('invalid_type');
    case 'multiChoice': {
      if (!Array.isArray(input) || input.some((x) => typeof x !== 'string')) {
        return refuse('invalid_type');
      }
      const options = (field.options ?? []).map((o) => o.id);
      if (input.some((x: string) => !options.includes(x))) return refuse('unknown_option');
      const chosen = options.filter((id) => input.includes(id));
      return ok(chosen.length === 0 ? null : chosen);
    }
    case 'multiReference':
    case 'attachment':
      return normalizeIds(input, MAX_IDS[field.type] as number);
    default:
      return refuse('invalid_type');
  }
}

/** records.md §2.3: the values of a create or an update, normalized, with every issue found. */
export function validateValues(
  type: RecordTypeDef,
  input: Record<string, unknown>,
  mode: 'create' | 'update',
): ValuesResult {
  const values: ValuesPatch = {};
  const issues: ValidationIssue[] = [];
  const fields = new Map(type.fields.map((f) => [f.id, f]));
  for (const [key, raw] of Object.entries(input)) {
    const field = fields.get(key);
    if (!field) {
      issues.push({ path: key, code: 'unknown_field' });
      continue;
    }
    const result = normalizeValue(field, raw);
    if (!result.ok) {
      issues.push({ path: key, code: result.code });
    } else if (result.value === null) {
      if (field.required) issues.push({ path: key, code: 'required' });
      else if (mode === 'update') values[key] = null;
    } else {
      values[key] = result.value;
    }
  }
  if (mode === 'create') {
    for (const field of type.fields) {
      if (field.required && !Object.hasOwn(input, field.id)) {
        issues.push({ path: field.id, code: 'required' });
      }
    }
  }
  return { values, issues };
}
