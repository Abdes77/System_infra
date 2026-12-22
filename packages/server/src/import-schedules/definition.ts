// The one judge of what a scheduled import is (docs/design/part-09.md 2.43, 4.6): whether a person
// may have this definition write records, with the rights given. Asked before a preview, before a
// schedule is stored, and at each firing with the owner's rights of that moment. Pure: the caller
// reads the connection. The rules of the file itself (`mayImport`, `readHeader`, `matchFieldOf`) are
// those of `../procedures/csv-import.ts`, so nothing passes here that the import refuses as a whole.
//
// What it answers tells nothing of what the person cannot see: a type without any right for them is
// a type that does not exist, a field hidden from them is a field that does not exist, and of a type
// they do not know nothing else is judged.
import type { ImportDefinition } from '@erp/api-contract';
import { type FeatureKey, isJsonPointer } from '@erp/config';
import type { ValidationIssue } from '@erp/db';
import type { FieldDef, RecordTypeDef, TypePolicy } from '@erp/records';
import type { AccessPolicy, SchemaView } from '@erp/records/model';
import { nextRunAt, type Trigger } from '@erp/workflow';
import { type ConnectionRow, usableConnection } from '../connectors/index.ts';
import {
  type Column,
  isComputed,
  matchFieldOf,
  mayImport,
  policyOf,
  readHeader,
  visibleFields,
} from '../procedures/csv-import.ts';
import { columnOf, type ImportMapping } from './map.ts';

/** The feature the job of an import runs under. */
export const IMPORT_FEATURE = 'records.csv' satisfies FeatureKey;

/** When a scheduled import runs: a workflow's schedule trigger without its `kind`. */
export type ImportSchedule = Omit<Extract<Trigger, { kind: 'schedule' }>, 'kind'>;

/** The rights a definition is judged with: a person's schema, policy (`accessFor`) and features. */
export interface DefinitionAccess {
  schema: SchemaView;
  policy: AccessPolicy;
  features: readonly string[];
}

/** The type of a definition as the person knows it; undefined when they have no right on it. */
export function importTypeOf(
  access: Pick<DefinitionAccess, 'schema' | 'policy'>,
  typeId: string,
): { type: RecordTypeDef; rule: TypePolicy } | undefined {
  const type = access.schema.types.find((t) => t.id === typeId);
  const rule = policyOf(access.policy, typeId);
  // The rule by which `config.resolved` shows a type.
  if (!type || !rule || ![rule.read, rule.create, rule.update, rule.delete].some((r) => r.allow)) {
    return undefined;
  }
  return { type, rule };
}

/** What is wrong with the connection and the call; the connection was read by the caller. */
function callIssue(
  access: DefinitionAccess,
  connection: ConnectionRow | null,
  d: ImportDefinition,
): ValidationIssue | undefined {
  // Null for no connection of this tenant; a row of another id would be the caller's mistake.
  const own = connection?.id === d.connectionId ? connection : null;
  const found = usableConnection(own, access.features);
  if ('refusal' in found) {
    const code = found.refusal === 'connection_missing' ? 'unknown_connection' : found.refusal;
    return { path: 'connectionId', code };
  }
  const op = found.def.operations.find((o) => o.key === d.operation);
  return op?.rows?.(d.input) === true
    ? undefined
    : { path: 'operation', code: 'operation_not_allowed' };
}

/** Why the person cannot have this field written, or undefined. */
function fieldIssue(field: FieldDef, rule: TypePolicy): string | undefined {
  if (field.type === 'attachment') return 'field_unsupported';
  // The value is the platform's: a formula's or the next number. The store drops what is sent.
  if (isComputed(field) || (field.autoNumber !== undefined && field.autoNumber !== null)) {
    return 'field_computed';
  }
  return rule.readonly.includes(field.id) ? 'field_readonly' : undefined;
}

/** The issues of the mapping, at most one for the field of each entry, and the sound columns. */
function mappingIssues(
  type: RecordTypeDef,
  rule: TypePolicy,
  mapping: ImportMapping,
): { issues: ValidationIssue[]; columns: Column[] } {
  const issues: ValidationIssue[] = [];
  const columns: Column[] = [];
  const visible = new Map(visibleFields(type, rule).map((f) => [f.id, f] as const));
  for (const [i, { fieldId, part }] of mapping.entries()) {
    const at = (member: string, code: string) =>
      issues.push({ path: `mapping.${i}.${member}`, code });
    const field = visible.get(fieldId);
    if (!field) {
      at('fieldId', 'unknown_field');
      continue;
    }
    const refused = fieldIssue(field, rule);
    if (refused !== undefined) {
      at('fieldId', refused);
      continue;
    }
    const column = columnOf(field, part);
    if (!column) {
      at('part', 'part_mismatch');
      continue;
    }
    if (columns.some((c) => c.header === column.header && c.field.id === field.id)) {
      at('fieldId', 'duplicate_field');
      continue;
    }
    // The import finds a column by its name alone: a field with the key `id` would be read as the
    // record's id, and `price_currency` can be the currency of `price` or a field of its own.
    const [read] = readHeader(type, rule, [column.header]).columns;
    if (!read || read === 'id' || read.field.id !== field.id || read.part !== column.part) {
      at('fieldId', 'field_unsupported');
      continue;
    }
    columns.push(column);
  }
  return { issues, columns };
}

function scheduleIssue(schedule: ImportSchedule): ValidationIssue | undefined {
  try {
    nextRunAt({ kind: 'schedule', ...schedule }, new Date());
    return undefined;
  } catch (error) {
    if (error instanceof RangeError) return { path: 'schedule', code: 'invalid_schedule' };
    throw error;
  }
}

/**
 * Everything that keeps the person from having `d` write records; empty when nothing does.
 * `connection` is the row `d.connectionId` names in the person's tenant, or null. In the order of
 * the import's own refusals, so that the first one can stand for all: the feature, the connection,
 * the operation, the pointers, the type, the fields, the match field, the schedule.
 */
export function definitionIssues(
  access: DefinitionAccess,
  connection: ConnectionRow | null,
  d: ImportDefinition & { schedule?: ImportSchedule },
): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const add = (path: string, code: string) => issues.push({ path, code });
  if (!access.features.includes(IMPORT_FEATURE)) add('feature', 'feature_off');
  const call = callIssue(access, connection, d);
  if (call) issues.push(call);

  const json = d.rows.format === 'json';
  if (d.rows.format === 'json' && !isJsonPointer(d.rows.pointer)) add('rows', 'pointer_invalid');
  for (const [i, { from }] of d.mapping.entries()) {
    // The names of a CSV header are read without the space around them: one with it is never found.
    if (json ? !isJsonPointer(from) : from === '' || from !== from.trim()) {
      add(`mapping.${i}.from`, 'pointer_invalid');
    }
  }

  const known = importTypeOf(access, d.typeId);
  if (!known) add('typeId', 'unknown_type');
  else {
    const { type, rule } = known;
    if (!mayImport(rule, 'create')) add('typeId', 'forbidden');
    const mapped = mappingIssues(type, rule, d.mapping);
    issues.push(...mapped.issues);
    if (d.matchFieldId !== undefined) {
      const match = matchFieldOf(type, rule, mapped.columns, d.matchFieldId);
      if ('code' in match) add('matchFieldId', match.code);
    }
  }

  const schedule = d.schedule && scheduleIssue(d.schedule);
  if (schedule) issues.push(schedule);
  return issues;
}
