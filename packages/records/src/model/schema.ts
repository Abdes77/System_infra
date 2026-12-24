// Schema checks (docs/contracts/records.md §3.2, §3.3). Pure.
import type { ValidationIssue } from '@erp/db';
import type { FieldDef, RecordTypeDef, SchemaView } from '../contract.ts';
import { formulaIssues } from '../formula/issues.ts';
import { parsePattern, patternNeedsEntity } from './pattern.ts';
import {
  columnDefOf,
  columnKindOf,
  documentTypeOf,
  isSystemField,
  type TypedTableDef,
  typedTableOf,
} from './typed-tables.ts';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const KEY_RE = /^[a-z][a-z0-9_]{0,39}$/;
const NAME_RE = /^[a-z][a-z0-9_]{0,62}$/;
/** An option id (records.md §3.2); the scope of a number counted per a choice field holds one too. */
export const OPTION_ID = /^(?=.{1,64}$)[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+)*$/;
const LABEL_TYPES = new Set(['text', 'email', 'phone', 'url']);
/** The types that may carry `unique`. */
const UNIQUE_TYPES = new Set(['text', 'number', 'date', 'email', 'phone', 'url', 'reference']);
/** The types that may carry `onDelete`. */
const LINK_TYPES = new Set(['reference', 'multiReference']);
const PREFIX_RE = /^[A-Za-z0-9 _./-]{0,20}$/;

/**
 * Whether the options `unique`, `onDelete`, `autoNumber` and `orgUnitDefault` of a field fit
 * together (§3.2).
 */
function settingsSound(field: FieldDef): boolean {
  const { unique, onDelete, autoNumber, orgUnitDefault } = field;
  if (orgUnitDefault !== undefined) {
    if (field.type !== 'orgUnit' || orgUnitDefault !== 'creator') return false;
  }
  if (unique !== undefined && unique !== false) {
    if (unique !== true || !UNIQUE_TYPES.has(field.type)) return false;
    if (autoNumber !== undefined) return false;
  }
  if (onDelete !== undefined) {
    if (!LINK_TYPES.has(field.type)) return false;
    if (onDelete !== 'clear' && onDelete !== 'block' && onDelete !== 'cascade') return false;
  }
  if (autoNumber !== undefined) {
    if (field.type !== 'text' || typeof autoNumber !== 'object' || autoNumber === null) {
      return false;
    }
    const { prefix, digits } = autoNumber;
    if (prefix !== undefined && (typeof prefix !== 'string' || !PREFIX_RE.test(prefix))) {
      return false;
    }
    if (
      digits !== undefined &&
      (typeof digits !== 'number' || !Number.isInteger(digits) || digits < 1 || digits > 12)
    ) {
      return false;
    }
  }
  return true;
}

/**
 * Whether the pattern members of `field.autoNumber` fit (docs/design/part-07.md 4.6): a pattern
 * `parsePattern` takes, never together with `prefix` or `digits`; `dateFieldId` a `date` field of
 * `type`; `perFieldId` a `choice`, `reference` or `legalEntity` field of `type`, and for a pattern
 * with `{ENTITY}`, `{FY}` or `{FYY}` a `required` `legalEntity` field (docs/design/part-14.md 4.6).
 */
function patternSound(type: RecordTypeDef, field: FieldDef): boolean {
  const { autoNumber } = field;
  if (typeof autoNumber !== 'object' || autoNumber === null) return true;
  const { pattern, dateFieldId, perFieldId, prefix, digits } = autoNumber;
  const typeOf = (id: unknown) => type.fields.find((f) => f.id === id)?.type;
  if (pattern !== undefined) {
    const parsed = parsePattern(pattern);
    if (parsed === null) return false;
    if (patternNeedsEntity(parsed)) {
      const per = type.fields.find((f) => f.id === perFieldId);
      if (per?.type !== 'legalEntity' || per.required !== true) return false;
    }
    if (prefix !== undefined || digits !== undefined) return false;
  }
  if (dateFieldId !== undefined && typeOf(dateFieldId) !== 'date') return false;
  if (perFieldId !== undefined) {
    const kind = typeOf(perFieldId);
    if (kind !== 'choice' && kind !== 'reference' && kind !== 'legalEntity') return false;
  }
  return true;
}

/**
 * Whether `autoNumber.at` of `field` fits (docs/design/part-15.md D8). The number of a document, the
 * system field on the column `number` of a document table, is taken at posting, and nothing else is:
 * `at: 'post'` anywhere else is refused, and so is `autoNumber` without it on any system field of
 * such a table, which no create may write. A posting counts by the company and the date of the
 * document only, both fixed once it is posted; a pattern with a period names the date.
 */
function postingSound(type: RecordTypeDef, field: FieldDef): boolean {
  const { autoNumber } = field;
  if (typeof autoNumber !== 'object' || autoNumber === null) return true;
  const { at, pattern, perFieldId, dateFieldId } = autoNumber;
  if (at !== undefined && at !== 'create' && at !== 'post') return false;
  const document = typedTableOf(type)?.document;
  const system = document !== undefined && isSystemField(type, field);
  if (at !== 'post') return !system;
  if (!system || field.column !== 'number') return false;
  const names = (id: string | undefined, column: string) =>
    id !== undefined && type.fields.some((f) => f.id === id && f.column === column);
  if (perFieldId !== undefined && !names(perFieldId, document.entityColumn)) return false;
  if (dateFieldId !== undefined) return names(dateFieldId, document.dateColumn);
  return (parsePattern(pattern)?.period ?? 'none') === 'none';
}

/**
 * Whether a field with a column fits the registry (docs/design/part-15.md D3): the table declares
 * the column with the kind of the field's type; the system writes a system column, so a formula
 * has no say in it; and the parent field of a line table is a reference to the type on the parent
 * table that takes the lines along when a draft is deleted. Any other `onDelete` would have to
 * empty the parent column, which the guard of the table refuses for ever.
 */
function columnSound(
  schema: SchemaView,
  type: RecordTypeDef,
  field: FieldDef,
  table: TypedTableDef,
): boolean {
  const column = columnDefOf(type, field);
  if (column === null || column.kind !== columnKindOf(field.type)) return false;
  if (
    isSystemField(type, field) &&
    (field.computed !== undefined || field.defaultValue !== undefined)
  ) {
    return false;
  }
  if (table.parent === undefined || field.column !== table.parent.column) return true;
  const parent = documentTypeOf(schema, table.parent.table);
  return (
    field.type === 'reference' &&
    parent !== null &&
    field.targetTypeId === parent.id &&
    field.onDelete === 'cascade'
  );
}

/** Whether every column of a `mapAll` table that is not `optional` has a field. */
function mapsAll(type: RecordTypeDef, table: TypedTableDef): boolean {
  if (table.mapAll !== true) return true;
  const mapped = new Set(type.fields.map((f) => f.column));
  return Object.entries(table.columns).every(
    ([name, c]) => c.optional === true || mapped.has(name),
  );
}

const typePath = (type: RecordTypeDef) => `types.${type.id}`;
const fieldPath = (type: RecordTypeDef, field: FieldDef) => `${typePath(type)}.fields.${field.id}`;

/** records.md §3.2: what is wrong with a schema; empty when it is sound. */
export function schemaIssues(schema: SchemaView): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const add = (path: string, code: string) => issues.push({ path, code });
  const typeIds = new Set(schema.types.map((t) => t.id));
  const seenTypeIds = new Set<string>();
  const seenFieldIds = new Set<string>();
  const seenTypeKeys = new Set<string>();
  for (const type of schema.types) {
    const here = typePath(type);
    if (!UUID_RE.test(type.id)) add(here, 'invalid_id');
    if (seenTypeIds.has(type.id)) add(here, 'duplicate_id');
    seenTypeIds.add(type.id);
    if (!KEY_RE.test(type.key)) add(here, 'invalid_key');
    if (seenTypeKeys.has(type.key)) add(here, 'duplicate_key');
    seenTypeKeys.add(type.key);
    const table = typedTableOf(type);
    if (type.storage === 'table') {
      // Every registered name has the form of `NAME_RE`. One table holds one type: the smallest id.
      if (table === null || documentTypeOf(schema, table.table)?.id !== type.id) {
        add(here, 'invalid_storage');
      }
      if (table !== null && !mapsAll(type, table)) add(here, 'invalid_column');
    } else if (type.table !== undefined) {
      add(here, 'invalid_storage');
    }
    const label = type.labelFieldId;
    if (label !== undefined) {
      const f = type.fields.find((x) => x.id === label);
      if (!f || !LABEL_TYPES.has(f.type)) add(here, 'invalid_label');
    }
    const seenKeys = new Set<string>();
    const columns = new Set<string>();
    for (const field of type.fields) {
      const at = fieldPath(type, field);
      if (!UUID_RE.test(field.id)) add(at, 'invalid_id');
      if (seenFieldIds.has(field.id)) add(at, 'duplicate_id');
      seenFieldIds.add(field.id);
      if (!KEY_RE.test(field.key)) add(at, 'invalid_key');
      if (seenKeys.has(field.key)) add(at, 'duplicate_key');
      seenKeys.add(field.key);
      if (field.column !== undefined) {
        const used =
          field.type === 'money' ? [field.column, `${field.column}_currency`] : [field.column];
        if (
          type.storage !== 'table' ||
          !NAME_RE.test(field.column) ||
          used.some((c) => columns.has(c)) ||
          (table !== null && !columnSound(schema, type, field, table))
        ) {
          add(at, 'invalid_column');
        }
        for (const c of used) columns.add(c);
      }
      const isChoice = field.type === 'choice' || field.type === 'multiChoice';
      if (isChoice) {
        const ids = (field.options ?? []).map((o) => o.id);
        if (
          ids.length === 0 ||
          ids.some((id) => !OPTION_ID.test(id)) ||
          new Set(ids).size !== ids.length
        ) {
          add(at, 'invalid_options');
        }
      } else if (field.options !== undefined) {
        add(at, 'invalid_options');
      }
      if (field.type === 'reference') {
        if (field.targetTypeId !== undefined && !typeIds.has(field.targetTypeId)) {
          add(at, 'invalid_target');
        }
      } else if (field.type === 'multiReference') {
        // Unlike `reference`, the target is required: the value means nothing without it.
        if (field.targetTypeId === undefined || !typeIds.has(field.targetTypeId)) {
          add(at, 'invalid_target');
        }
      } else if (field.targetTypeId !== undefined) {
        add(at, 'invalid_target');
      }
      if (!settingsSound(field)) add(at, 'invalid_setting');
      if (!patternSound(type, field) || !postingSound(type, field)) {
        add(`${at}.autoNumber`, 'invalid_setting');
      }
    }
  }
  // Formulas, computed fields and rules (docs/design/part-07.md 4.6), at the member's path.
  issues.push(...formulaIssues(schema));
  return issues;
}

/** records.md §3.3: the changes from `before` to `after` that are never allowed. */
export function schemaChangeIssues(before: SchemaView, after: SchemaView): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const oldTypes = new Map(before.types.map((t) => [t.id, t]));
  const oldFields = new Map(before.types.flatMap((t) => t.fields.map((f) => [f.id, f] as const)));
  for (const type of after.types) {
    const was = oldTypes.get(type.id);
    if (was) {
      if (was.key !== type.key) issues.push({ path: typePath(type), code: 'key_changed' });
      if (was.storage !== type.storage || was.table !== type.table) {
        issues.push({ path: typePath(type), code: 'storage_changed' });
      }
    }
    for (const field of type.fields) {
      const old = oldFields.get(field.id);
      if (!old) continue;
      const path = fieldPath(type, field);
      if (old.key !== field.key) issues.push({ path, code: 'key_changed' });
      if (old.type !== field.type) issues.push({ path, code: 'type_changed' });
      if (old.column !== field.column) issues.push({ path, code: 'storage_changed' });
    }
  }
  return issues;
}
