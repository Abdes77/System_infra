// Pure helpers of the form and detail blocks: which fields a section shows, which record the
// block is about, what a save sends. No React here.
import type { ResolvedRecordType } from '@erp/config';
import type { Scope, ScopeValue } from '@erp/records/expr';
import type { RecordRow, FieldValue as StoredValue, Values, ValuesPatch } from '@erp/records/model';
import type { DataNeed } from '../../contract.ts';
import { sameValue } from '../../fields/format.ts';
import { fieldOf, type ListField } from '../list/query.ts';
import { type RecordOperand, type Section, UUID } from './settings.ts';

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

/** Ids of the required fields that have no value; a boolean always has one. */
export function missingRequired(
  fields: readonly ListField[],
  valueOfField: (id: string) => StoredValue | null | undefined,
): string[] {
  return fields
    .filter((f) => f.field.required && !f.field.readonly && f.field.type !== 'boolean')
    .filter((f) => isEmpty(valueOfField(f.ref)))
    .map((f) => f.ref);
}

/** After a conflict: the fields the user changed whose value on the server is now different. */
export function differing(draft: Draft, current: Values): string[] {
  return Object.entries(draft)
    .filter(([id, value]) => !sameValue(value, current[id]))
    .map(([id]) => id);
}
