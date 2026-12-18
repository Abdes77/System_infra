// Field mappings of an integration rule (autobuild/SPEC.md Q37.72; docs/design/part-37.md): which
// values of a record go into which fields of a vendor object. A mapping is JSON, never code: a
// list of `{ source, target, transform?, country? }`. `source` is a custom field id of the rule's
// record type or a system name (records.md §2.5); `target` a field of the adapter's object. Pure:
// no database, no network.
//
// Ported from the owner's repository (https://github.com/Abdes77/customer-support branch
// claude/autobuild, owner's own code, see THIRD_PARTY.md): `valueAt`, `asText`, `transformValue`,
// `applyFieldMapping` and `MAX_FIELD_LENGTH` of `packages/integrations/src/mapping.ts`, and
// `splitName` of `packages/integrations/src/payload.ts`. The source's catalogue of sources, its
// `toE164`, its payload fingerprint and its lead-report notes are not ported: the platform has the
// record's own fields, `normalizePhoneKey`, `definitionHash` and no lead report.
import { fromMinor, toJsNumber } from '@erp/formula/eval';
import { type FieldTypeKey, type RecordRow, type RecordTypeDef, SYSTEM_FIELDS } from '@erp/records';
import { currencyDigits } from '@erp/records/formula';
import {
  type CountryCode,
  isSupportedCountry,
  parsePhoneNumberFromString,
} from 'libphonenumber-js';
import { z } from 'zod';
import { normalizeEmailKey, normalizePhoneKey } from '../address-keys.ts';
import { definitionHash } from '../workflows/runs.ts';
import type { AdapterObject, IntegrationAdapter, PushPayload } from './adapter.ts';

export const TRANSFORMS = [
  'text',
  'email',
  'phone_e164',
  'number',
  'boolean',
  'money',
  'date',
  'dateTime',
  'first_name',
  'last_name',
] as const;
export type Transform = (typeof TRANSFORMS)[number];

export interface MappingEntry {
  /** A custom field id of the rule's type, or a system name (`id`, `ownerId`, ...). */
  source: string;
  /** A field name of the vendor object (`<prefix>.<field>` for the parent of an object). */
  target: string;
  transform?: Transform;
  /** ISO 3166 alpha-2; only with `phone_e164`: the country of a number written without `+`. */
  country?: string;
}

export interface MappingIssue {
  path: string;
  code: string;
}

export class MappingError extends Error {
  readonly issues: MappingIssue[];
  constructor(issues: MappingIssue[]) {
    super(`invalid mapping: ${issues.map((i) => `${i.path} ${i.code}`).join(', ')}`);
    this.name = 'MappingError';
    this.issues = issues;
  }
}

/** Most entries a mapping holds. */
export const MAPPING_ENTRIES_MAX = 50;
/** Longest text a mapped field carries; a vendor field is no place for a whole document. */
export const MAX_FIELD_LENGTH = 10_000;
const TARGET = /^[A-Za-z_][A-Za-z0-9_.]{0,99}$/;

const entrySchema = z.strictObject({
  source: z.string().min(1).max(100),
  target: z.string().regex(TARGET),
  transform: z.enum(TRANSFORMS).optional(),
  country: z
    .string()
    .regex(/^[A-Z]{2}$/)
    .refine((code) => isSupportedCountry(code), { message: 'unsupported_country' })
    .optional(),
});

const mappingSchema = z
  .array(entrySchema)
  .max(MAPPING_ENTRIES_MAX)
  .superRefine((entries, ctx) => {
    const seen = new Set<string>();
    entries.forEach((entry, index) => {
      if (seen.has(entry.target)) {
        ctx.addIssue({ code: 'custom', path: [index, 'target'], message: 'duplicate_target' });
      }
      seen.add(entry.target);
      if (entry.country !== undefined && entry.transform !== 'phone_e164') {
        ctx.addIssue({ code: 'custom', path: [index, 'country'], message: 'country_not_allowed' });
      }
    });
  });

/** The mapping in `json`, or a `MappingError` with the paths and codes of what is wrong. */
export function parseMapping(json: unknown): MappingEntry[] {
  const parsed = mappingSchema.safeParse(json);
  if (parsed.success) return parsed.data as MappingEntry[];
  throw new MappingError(
    parsed.error.issues.map((issue) => ({
      path: issue.path.join('.'),
      code: issue.code === 'custom' ? issue.message : issue.code,
    })),
  );
}

// ---------- what a rule may hold ----------

/** The types of source field each transform fits (records.md §2.1 stored forms). */
const FITS: Readonly<Record<Transform, readonly FieldTypeKey[] | 'not_money'>> = {
  text: 'not_money',
  email: ['text', 'longText', 'email'],
  phone_e164: ['text', 'phone'],
  number: ['number', 'text'],
  boolean: ['boolean', 'text'],
  money: ['money'],
  date: ['date', 'dateTime'],
  dateTime: ['dateTime', 'date'],
  first_name: ['text', 'longText'],
  last_name: ['text', 'longText'],
};

function transformFits(transform: Transform, type: FieldTypeKey): boolean {
  const fits = FITS[transform];
  return fits === 'not_money' ? type !== 'money' : fits.includes(type);
}

/** The type a source behaves as: a custom field's type, or a system field's (§2.5). */
function sourceType(type: RecordTypeDef, source: string): FieldTypeKey | undefined {
  const field = type.fields.find((f) => f.id === source);
  if (field !== undefined) return field.type;
  return Object.hasOwn(SYSTEM_FIELDS, source)
    ? SYSTEM_FIELDS[source as keyof typeof SYSTEM_FIELDS].type
    : undefined;
}

/** The transform of an entry; money without one is sent in major units, never as an object. */
function transformOf(entry: MappingEntry, type: FieldTypeKey | undefined): Transform | undefined {
  return entry.transform ?? (type === 'money' ? 'money' : undefined);
}

interface TargetField {
  key: string;
  required: boolean;
}

/** The own fields of an object and the fields of the parent a prefixed target belongs to. */
function targetsOf(
  adapter: IntegrationAdapter,
  object: AdapterObject,
): { own: AdapterObject; parent: { prefix: string; object: AdapterObject } | null } | null {
  if (object.parent === undefined) return { own: object, parent: null };
  const parent = adapter.objects.find((o) => o.key === object.parent?.object);
  if (parent === undefined) return null;
  return { own: object, parent: { prefix: object.parent.prefix, object: parent } };
}

function knownTarget(object: AdapterObject, name: string): boolean {
  if (object.fields.some((f) => f.key === name)) return true;
  // `customTargets` is an anchored pattern written by the adapter's author: data, not code.
  return object.customTargets !== undefined && new RegExp(object.customTargets).test(name);
}

function requiredOf(object: AdapterObject, prefix: string): TargetField[] {
  return object.fields
    .filter((f) => f.required === true)
    .map((f) => ({ key: `${prefix}${f.key}`, required: true }));
}

export interface MappingCheck {
  type: RecordTypeDef;
  adapter: IntegrationAdapter;
  /** The key of the adapter's object the rule pushes. */
  object: string;
  mapping: readonly MappingEntry[];
  /** `hiddenFor` of the publish check: true when the holder may not read the field. */
  hidden: (typeId: string, fieldId: string) => boolean;
}

/**
 * What is wrong with a mapping, in entry order: `unknown_field` (a source that is no field or
 * system name of the type, or that is hidden: the answer a hidden field always gets,
 * permissions.md §3.5), `unknown_target`, `transform_mismatch`, and `missing_required` for a
 * required field of the object (or of its parent) that no entry maps. Empty when it is fine.
 */
export function mappingIssues(check: MappingCheck): MappingIssue[] {
  const { type, adapter, mapping, hidden } = check;
  const object = adapter.objects.find((o) => o.key === check.object);
  const targets = object === undefined ? null : targetsOf(adapter, object);
  if (object === undefined || targets === null) return [{ path: 'object', code: 'unknown_object' }];
  const issues: MappingIssue[] = [];
  const head = targets.parent === null ? null : `${targets.parent.prefix}.`;
  mapping.forEach((entry, index) => {
    // A hidden source is an unknown one in every respect: its type is never compared.
    const known = sourceType(type, entry.source);
    const kind = known === undefined || hidden(type.id, entry.source) ? undefined : known;
    if (kind === undefined) issues.push({ path: `${index}.source`, code: 'unknown_field' });
    const onParent = head !== null && entry.target.startsWith(head);
    const targetKnown =
      onParent && targets.parent !== null
        ? knownTarget(targets.parent.object, entry.target.slice(head.length))
        : knownTarget(object, entry.target);
    if (!targetKnown) issues.push({ path: `${index}.target`, code: 'unknown_target' });
    if (
      entry.transform !== undefined &&
      kind !== undefined &&
      !transformFits(entry.transform, kind)
    ) {
      issues.push({ path: `${index}.transform`, code: 'transform_mismatch' });
    }
  });
  const mapped = new Set(mapping.map((e) => e.target));
  const required = [
    ...requiredOf(object, ''),
    ...(targets.parent === null
      ? []
      : requiredOf(targets.parent.object, `${targets.parent.prefix}.`)),
  ];
  for (const field of required) {
    if (!mapped.has(field.key))
      issues.push({ path: `required.${field.key}`, code: 'missing_required' });
  }
  return issues;
}

// ---------- applying a mapping ----------

type MappedValue = string | number | boolean;

/** The own property `key` of a plain object (never the prototype's). */
function valueAt(root: Readonly<Record<string, unknown>>, key: string): unknown {
  return Object.hasOwn(root, key) ? root[key] : undefined;
}

/** Plain text of a stored value: arrays joined, objects as their values. */
export function asText(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value === 'string') return value.trim().length > 0 ? value.trim() : null;
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : null;
  if (typeof value === 'boolean') return value ? 'yes' : 'no';
  if (Array.isArray(value)) {
    const parts = value.map(asText).filter((part): part is string => part !== null);
    return parts.length > 0 ? parts.join(', ') : null;
  }
  if (typeof value === 'object') {
    const parts = Object.values(value as Record<string, unknown>)
      .map(asText)
      .filter((part): part is string => part !== null);
    return parts.length > 0 ? parts.join(', ') : null;
  }
  return null;
}

/** `name` split at the last space; one word is a first name. */
export function splitName(name: string | null): {
  readonly firstName: string | null;
  readonly lastName: string | null;
} {
  const clean = (name ?? '').replace(/\s+/g, ' ').trim();
  if (clean.length === 0) return { firstName: null, lastName: null };
  const at = clean.lastIndexOf(' ');
  if (at <= 0) return { firstName: clean, lastName: null };
  return { firstName: clean.slice(0, at), lastName: clean.slice(at + 1) };
}

/** E.164 of a number: with `+` (or `00`) as it is, without it by the entry's `country`; else null. */
function phoneOf(text: string, country: string | undefined): string | null {
  const international = normalizePhoneKey(text);
  if (international !== null) return international;
  if (country === undefined || /^(\+|00)/.test(text.trim())) return null;
  try {
    const parsed = parsePhoneNumberFromString(text, country as CountryCode);
    return parsed?.isValid() ? parsed.number : null;
  } catch {
    return null;
  }
}

/** Money `{ amount, currency }` in minor units as a number in major units of the currency. */
function majorUnits(value: unknown): number | null {
  if (value === null || typeof value !== 'object') return null;
  const { amount, currency } = value as { amount?: unknown; currency?: unknown };
  if (typeof amount !== 'number' || !Number.isSafeInteger(amount)) return null;
  if (typeof currency !== 'string' || !/^[A-Z]{3}$/.test(currency)) return null;
  return toJsNumber(fromMinor(amount, currency, currencyDigits(currency)).amount);
}

function instantOf(value: unknown): Date | null {
  const text = asText(value);
  if (text === null) return null;
  const time = Date.parse(text);
  return Number.isNaN(time) ? null : new Date(time);
}

function transformValue(
  value: unknown,
  transform: Transform | undefined,
  country: string | undefined,
): MappedValue | null {
  if (value === null || value === undefined) return null;
  switch (transform) {
    case 'number': {
      const number = typeof value === 'number' ? value : Number(asText(value) ?? Number.NaN);
      return Number.isFinite(number) ? number : null;
    }
    case 'boolean': {
      if (typeof value === 'boolean') return value;
      const text = (asText(value) ?? '').toLowerCase();
      if (['yes', 'true', 'y', '1'].includes(text)) return true;
      if (['no', 'false', 'n', '0'].includes(text)) return false;
      return null;
    }
    case 'date':
      return instantOf(value)?.toISOString().slice(0, 10) ?? null;
    case 'dateTime':
      return instantOf(value)?.toISOString() ?? null;
    case 'phone_e164': {
      const text = asText(value);
      return text === null ? null : phoneOf(text, country);
    }
    case 'email': {
      const text = asText(value);
      return text === null ? null : normalizeEmailKey(text);
    }
    case 'money':
      return majorUnits(value);
    case 'first_name':
      return splitName(asText(value)).firstName;
    case 'last_name':
      return splitName(asText(value)).lastName;
    case 'text':
      return asText(value);
    case undefined:
      if (typeof value === 'number' || typeof value === 'boolean') return value;
      return asText(value);
  }
}

export interface MappingResult {
  fields: PushPayload;
  /** The sources of entries that were left out because the type has no such field or name. */
  skipped: string[];
}

/**
 * The fields a vendor object receives from `row`, as the record store returned it (so a field
 * the store left out as hidden is not there and is never sent). A missing or empty value leaves
 * the target out (a vendor field is never blanked by a value we do not know); the first entry for
 * a target wins; text is cut at `MAX_FIELD_LENGTH` characters.
 */
export function applyMapping(
  type: RecordTypeDef,
  row: RecordRow,
  mapping: readonly MappingEntry[],
): MappingResult {
  const fields: Record<string, MappedValue> = {};
  const skipped: string[] = [];
  for (const entry of mapping) {
    const kind = sourceType(type, entry.source);
    if (kind === undefined) {
      skipped.push(entry.source);
      continue;
    }
    if (Object.hasOwn(fields, entry.target)) continue;
    const raw =
      Object.hasOwn(SYSTEM_FIELDS, entry.source) && !type.fields.some((f) => f.id === entry.source)
        ? valueAt(row as unknown as Record<string, unknown>, entry.source)
        : valueAt(row.values, entry.source);
    const value = transformValue(raw, transformOf(entry, kind), entry.country);
    if (value === null) continue;
    // Defined, not assigned: a target `__proto__` (the target pattern allows it) is a field too.
    Object.defineProperty(fields, entry.target, {
      value: typeof value === 'string' ? capText(value) : value,
      enumerable: true,
      writable: true,
      configurable: true,
    });
  }
  return { fields, skipped };
}

/** `text` cut at `MAX_FIELD_LENGTH` UTF-16 units, never in the middle of a surrogate pair. */
function capText(text: string): string {
  if (text.length <= MAX_FIELD_LENGTH) return text;
  const cut = text.slice(0, MAX_FIELD_LENGTH);
  const last = cut.charCodeAt(cut.length - 1);
  return last >= 0xd800 && last <= 0xdbff ? cut.slice(0, -1) : cut;
}

/** The sha256 of a payload (64 hex characters, the journal's `payload_hash`). */
export function payloadHash(fields: PushPayload): string {
  return definitionHash(fields);
}
