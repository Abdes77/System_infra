// Pure helpers of the form and detail blocks: which fields a section shows, which record the
// block is about, what a save sends. No React here.
import type { ResolvedField, ResolvedRecordType } from '@erp/config';
import type { Scope, ScopeValue } from '@erp/records/expr';
import {
  normalizeValue,
  type RecordRow,
  type FieldValue as StoredValue,
  type Values,
  type ValuesPatch,
} from '@erp/records/model';
import type { DataNeed, EventPayload } from '../../contract.ts';
import { sameValue } from '../../fields/format.ts';
import { fieldOf, type ListField } from '../list/query.ts';
import { type FormDefault, type RecordOperand, type Section, UUID } from './settings.ts';

export interface SectionView {
  title?: Record<string, string>;
  fields: ListField[];
}

/**
 * The sections as the user sees them: a field the resolved configuration does not have (hidden
 * from the user, or removed) is left out, and a section left without fields is dropped. A form
 * edits custom fields only (`customOnly`); a detail view may also show system fields.
 */
export function resolveSections(
  type: ResolvedRecordType,
  sections: readonly Section[],
  customOnly: boolean,
): SectionView[] {
  const out: SectionView[] = [];
  for (const s of sections) {
    const fields = s.fields.flatMap((ref) => {
      const f = fieldOf(type, ref);
      return f && !(customOnly && f.system) ? [f] : [];
    });
    if (fields.length > 0) out.push({ ...(s.title ? { title: s.title } : {}), fields });
  }
  return out;
}

/** The record id the operand names in the page scope; `null` when it has no usable value. */
export function resolveRecordId(operand: RecordOperand | undefined, scope: Scope): string | null {
  if (!operand) return null;
  let value: ScopeValue | undefined;
  if ('value' in operand) value = operand.value;
  else {
    const name = operand.var;
    if (name === 'user.id') value = scope.user.id;
    else if (name.startsWith('page.')) value = scope.page?.[name.slice(5)];
    else if (name.startsWith('vars.')) value = scope.vars?.[name.slice(5)];
  }
  return typeof value === 'string' && UUID.test(value) ? value : null;
}

const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const DATE_TIME =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,9})?)?(Z|[+-]\d{2}:\d{2})$/;

/** `YYYY-MM-DD` naming a real day. */
function isDay(year: number, month: number, day: number): boolean {
  const d = new Date(Date.UTC(year, month - 1, day));
  return d.getUTCFullYear() === year && d.getUTCMonth() === month - 1 && d.getUTCDate() === day;
}

/** The value in the stored form of the field type, or `undefined` when it does not fit. */
function fitted(field: ResolvedField, value: ScopeValue | undefined): StoredValue | undefined {
  if (value === null || value === undefined) return undefined;
  switch (field.type) {
    case 'text':
    case 'longText':
    case 'email':
    case 'phone':
    case 'url':
      return typeof value === 'string' && value !== '' ? value : undefined;
    case 'number':
      return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
    case 'boolean':
      return typeof value === 'boolean' ? value : undefined;
    case 'date': {
      const m = typeof value === 'string' ? DATE.exec(value) : null;
      return m && isDay(Number(m[1]), Number(m[2]), Number(m[3])) ? (value as string) : undefined;
    }
    case 'dateTime': {
      const m = typeof value === 'string' ? DATE_TIME.exec(value) : null;
      if (!m || !isDay(Number(m[1]), Number(m[2]), Number(m[3]))) return undefined;
      if (Number(m[4]) > 23 || Number(m[5]) > 59 || Number(m[6] ?? 0) > 59) return undefined;
      const at = new Date(value as string);
      return Number.isNaN(at.getTime()) ? undefined : at.toISOString();
    }
    case 'choice':
      return typeof value === 'string' && field.options?.some((o) => o.id === value)
        ? value
        : undefined;
    case 'reference':
    case 'user':
    case 'orgUnit':
    case 'legalEntity':
      return typeof value === 'string' && UUID.test(value) ? value : undefined;
    default:
      return undefined;
  }
}

/**
 * The stored form of a value for the field, or `undefined` when the field does not take it: the
 * wrong type, or a value the record store would refuse (a text with a line break or over its
 * length, a malformed e-mail, phone or URL). `money`, `multiChoice` and unknown types take none.
 */
export function fittedValue(
  field: ResolvedField,
  value: ScopeValue | undefined,
): StoredValue | undefined {
  const fit = fitted(field, value);
  if (fit === undefined) return undefined;
  const stored = normalizeValue(field, fit);
  return stored.ok && stored.value !== null ? stored.value : undefined;
}

/** The value an operand of `defaults` names; `undefined` when there is none. */
function defaultOperand(
  from: FormDefault['from'],
  scope: Scope,
  payload: EventPayload | undefined,
): ScopeValue | undefined {
  if ('value' in from) return from.value;
  if ('field' in from) return payload?.[from.field];
  const name = from.var;
  if (name === 'user.id') return scope.user.id;
  if (name === 'now') return scope.now;
  if (name === 'today') return scope.today ?? scope.now.slice(0, 10);
  if (name.startsWith('page.')) return scope.page?.[name.slice(5)];
  if (name.startsWith('vars.')) return scope.vars?.[name.slice(5)];
  return undefined;
}

/**
 * The starting values of a create form, by field id. A field the user does not see (not in the
 * resolved type), a read-only field, an unknown or system field, a `money` or `multiChoice`
 * field and a value that does not fit the field's type (or that the record store would refuse)
 * give no default. A default applies
 * whether or not a section shows the field.
 */
export function resolveDefaults(
  defaults: readonly FormDefault[] | undefined,
  type: ResolvedRecordType,
  scope: Scope,
  payload?: EventPayload,
): Values {
  const out: Values = {};
  for (const entry of defaults ?? []) {
    const field = type.fields.find((f) => f.id === entry.field);
    if (!field || field.readonly) continue;
    // Only a value the record store accepts, so a save never fails on a value the person did not
    // type.
    const value = fittedValue(field, defaultOperand(entry.from, scope, payload));
    if (value !== undefined) out[field.id] = value;
  }
  return out;
}

/** The record a form (in edit mode) or a detail view reads before the user acts. */
export function recordNeeds(
  typeId: string,
  operand: RecordOperand | undefined,
  scope: Scope,
  wanted = true,
): DataNeed[] {
  const id = wanted ? resolveRecordId(operand, scope) : null;
  return id ? [{ source: 'records', kind: 'record', typeId, id }] : [];
}

/** The payload of `saved` and `edit`: the record's id and version and its plain values by field. */
export function payloadOf(row: RecordRow): Record<string, ScopeValue> {
  const out: Record<string, ScopeValue> = { id: row.id, version: row.version };
  for (const [key, value] of Object.entries(row.values)) {
    if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
      out[key] = value;
    }
  }
  return out;
}

/** A system value of the row, or the stored value of a custom field. */
export function storedValue(row: RecordRow, field: ListField): StoredValue | undefined {
  if (!field.system) return row.values[field.ref];
  const v = (row as unknown as Record<string, unknown>)[field.ref];
  return typeof v === 'string' || typeof v === 'number' ? v : undefined;
}

/** What the user typed, by field id: `null` clears a field. */
export type Draft = Readonly<Record<string, StoredValue | null>>;

/** The fields the user changed: only these are sent with `expectedVersion`. */
export function changedPatch(base: Values, draft: Draft): ValuesPatch {
  const patch: ValuesPatch = {};
  for (const [id, value] of Object.entries(draft)) {
    if (!sameValue(value, base[id])) patch[id] = value;
  }
  return patch;
}

/** The values of a new record: what was entered, without the cleared fields. */
export function createValues(draft: Draft): Values {
  const out: Values = {};
  for (const [id, value] of Object.entries(draft)) {
    if (value !== null && !isEmpty(value)) out[id] = value;
  }
  return out;
}

export function isEmpty(value: StoredValue | null | undefined): boolean {
  return (
    value === null || value === undefined || value === '' || (Array.isArray(value) && !value.length)
  );
}

/**
 * Ids of the required fields that have no value; a boolean always has one. A numbered field
 * (`autoNumber`) is never asked for: the record store gives its value (records.md §6.8). Nor is
 * a company (`legalEntity`) when the form creates: the store fills the default one. An update
 * never fills, so on edit it stays required.
 */
export function missingRequired(
  fields: readonly ListField[],
  valueOfField: (id: string) => StoredValue | null | undefined,
  creating = false,
): string[] {
  return fields
    .filter(
      (f) =>
        f.field.required && !f.field.readonly && f.field.type !== 'boolean' && !f.field.autoNumber,
    )
    .filter((f) => !(creating && f.field.type === 'legalEntity'))
    .filter((f) => isEmpty(valueOfField(f.ref)))
    .map((f) => f.ref);
}

/** After a conflict: the fields the user changed whose value on the server is now different. */
export function differing(draft: Draft, current: Values): string[] {
  return Object.entries(draft)
    .filter(([id, value]) => !sameValue(value, current[id]))
    .map(([id]) => id);
}

/** Label fields whose stored value reads as a name; an id, a key or a day does not. */
const NAMING = new Set(['text', 'longText', 'email', 'phone', 'url', 'number', 'autonumber']);

/**
 * The name of a loaded record from its own values: its label field, when the user sees it and its
 * stored value reads as a name. Undefined otherwise.
 */
export function nameInRow(
  type: Pick<ResolvedRecordType, 'fields' | 'labelFieldId'>,
  row: Pick<RecordRow, 'values'>,
): string | undefined {
  const field = type.fields.find((f) => f.id === type.labelFieldId);
  const value = field && NAMING.has(field.type) ? row.values[field.id] : undefined;
  return typeof value === 'number' || (typeof value === 'string' && value)
    ? String(value)
    : undefined;
}
