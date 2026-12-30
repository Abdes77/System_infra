// The starting values a create form copies from other records (`copyFrom`), and the one place
// that says which source of a field's starting value wins.
import type { ResolvedField, ResolvedRecordType } from '@erp/config';
import type { Scope, ScopeValue } from '@erp/records/expr';
import {
  normalizeValue,
  type RecordRow,
  type FieldValue as StoredValue,
  type Values,
} from '@erp/records/model';
import { useRecord } from '../../hooks.ts';
import { type Draft, fittedValue, resolveRecordId } from './model.ts';
import type { CopySource } from './settings.ts';

/**
 * The values of a form's fields before the saved record, highest first: what the person typed
 * (`null` for a cleared field), a value copied by `copyFrom`, a value of `defaults`, the field's
 * own default formula. A source that has nothing for a field leaves it to the next.
 */
export function startingValues(
  typed: Draft,
  copied: Values,
  defaults: Values,
  formula: Values = {},
): Draft {
  return { ...formula, ...defaults, ...copied, ...typed };
}

/** A source value in the stored form of the target field; `undefined` when it does not fit. */
function taken(field: ResolvedField, value: StoredValue | undefined): StoredValue | undefined {
  if (value === undefined) return undefined;
  if (field.type === 'money' || field.type === 'multiChoice') {
    const stored = normalizeValue(field, value);
    return stored.ok && stored.value !== null ? stored.value : undefined;
  }
  return typeof value === 'object' ? undefined : fittedValue(field, value as ScopeValue);
}

/**
 * The copied values by target field id; `rows` stands beside `copyFrom`, `null` for a record that
 * is not there. A target the user does not see or may not write and a source value that is empty,
 * hidden from the user (not in the row) or does not fit give nothing; the first source that gives
 * a value for a field wins.
 */
export function copiedValues(
  copyFrom: readonly CopySource[] | undefined,
  rows: readonly (RecordRow | null)[],
  targetType: ResolvedRecordType,
): Values {
  const out: Values = {};
  for (const [i, source] of (copyFrom ?? []).entries()) {
    const row = rows[i];
    if (!row) continue;
    for (const { from, to } of source.fields) {
      const field = targetType.fields.find((f) => f.id === to);
      if (!field || field.readonly || Object.hasOwn(out, to)) continue;
      const value = taken(field, row.values[from]);
      if (value !== undefined) out[to] = value;
    }
  }
  return out;
}

/** One `useRecord` slot: a null id when the slot is unused or its operand names no record. */
function useSource(source: CopySource | undefined, unusedTypeId: string, scope: Scope) {
  const id = resolveRecordId(source?.recordId, scope);
  const record = useRecord(source?.typeId ?? unusedTypeId, id);
  return { row: record.row, loading: id !== null && record.status === 'pending' };
}

/** The copied values of the form, and whether a source record is still being read. */
export function useCopied(
  copyFrom: readonly CopySource[] | undefined,
  type: ResolvedRecordType,
  scope: Scope,
): { values: Values; loading: boolean } {
  // Always `COPY_SOURCES` calls, in the same order.
  const slots = [
    useSource(copyFrom?.[0], type.id, scope),
    useSource(copyFrom?.[1], type.id, scope),
    useSource(copyFrom?.[2], type.id, scope),
  ];
  return {
    values: copiedValues(
      copyFrom,
      slots.map((s) => s.row),
      type,
    ),
    loading: slots.some((s) => s.loading),
  };
}
