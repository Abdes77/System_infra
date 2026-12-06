// @erp/records/model: field types, the schema view, value validation and the access policy types
// (docs/contracts/records.md §2, §3). Safe for the browser.
import type { ValidationIssue } from '@erp/db';
import type {
  FieldDef,
  NormalizeResult,
  RecordTypeDef,
  SchemaView,
  ValuesResult,
} from '../contract.ts';
import { notBuilt } from '../pending.ts';

export type {
  AccessPolicy,
  AccessRule,
  ChoiceOption,
  ColumnKind,
  FieldClass,
  FieldDef,
  FieldOp,
  FieldTypeInfo,
  FieldTypeKey,
  FieldValue,
  Money,
  NormalizeResult,
  RecordRow,
  RecordTypeDef,
  SchemaView,
  StorageKind,
  SystemFieldName,
  TypePolicy,
  ValueIssueCode,
  Values,
  ValuesPatch,
  ValuesResult,
} from '../contract.ts';
export { FIELD_TYPE_KEYS, FIELD_TYPES, SYSTEM_FIELDS } from '../contract.ts';

/** records.md §2.2: one value in its stored form, `null` for no value, or why it is refused. */
export function normalizeValue(_field: FieldDef, _input: unknown): NormalizeResult {
  throw notBuilt('normalizeValue', 'S015');
}

/** records.md §2.3: the values of a create or an update, normalized, with every issue found. */
export function validateValues(
  _type: RecordTypeDef,
  _input: Record<string, unknown>,
  _mode: 'create' | 'update',
): ValuesResult {
  throw notBuilt('validateValues', 'S015');
}

/** records.md §3.2: what is wrong with a schema; empty when it is sound. */
export function schemaIssues(_schema: SchemaView): ValidationIssue[] {
  throw notBuilt('schemaIssues', 'S015');
}

/** records.md §3.3: the changes from `before` to `after` that are never allowed. */
export function schemaChangeIssues(_before: SchemaView, _after: SchemaView): ValidationIssue[] {
  throw notBuilt('schemaChangeIssues', 'S015');
}
