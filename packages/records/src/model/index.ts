// @erp/records/model: field types, the schema view, value validation and the access policy types
// (docs/contracts/records.md §2, §3). Safe for the browser.
export type {
  AccessBranch,
  AccessPolicy,
  AccessRule,
  BranchAction,
  ChoiceOption,
  ColumnKind,
  FieldClass,
  FieldDef,
  FieldOp,
  FieldTypeInfo,
  FieldTypeKey,
  FieldValue,
  HistoryCause,
  HistoryEntry,
  HistoryPage,
  Money,
  NormalizeResult,
  RecordRow,
  RecordRuleDef,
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
export {
  BRANCH_ACTIONS,
  BUILT_IN_TAGS,
  FIELD_TAGS_MAX,
  FIELD_TYPE_KEYS,
  FIELD_TYPES,
  SYSTEM_FIELDS,
  TAG_PATTERN,
} from '../contract.ts';
export {
  changedFieldValues,
  changedFormulas,
  effectivePolicy,
  type FormulaPlace,
  formulaReadsHidden,
  withComputedTags,
} from '../formula/classify.ts';
export { computedModes } from '../formula/modes.ts';
export { formatPattern, parsePattern } from './pattern.ts';
export {
  isPersonalFieldType,
  normalizePersonalValue,
  PERSONAL_FIELD_TYPES,
  PERSONAL_LABEL_MAX,
  PERSONAL_OPTIONS_MAX,
  type PersonalField,
  type PersonalFieldType,
  type PersonalOption,
  personalLabel,
  shownPersonalValue,
  toFieldDef,
} from './personal-field.ts';
export { schemaChangeIssues, schemaIssues } from './schema.ts';
export { unstorableText } from './storable-text.ts';
export {
  columnKindOf,
  documentTypeOf,
  fieldOfColumn,
  isSystemField,
  TYPED_TABLES,
  type TypedColumnDef,
  type TypedTableDef,
  typedTable,
  typedTableOf,
  withDefaults,
} from './typed-tables.ts';
export { normalizeValue, validateValues } from './values.ts';

// T21AS06b: added for the offline answers (packages/runtime/src/offline/local.ts).
import { LIST_LIMIT_DEFAULT } from '../contract.ts';

export { LIST_LIMIT_DEFAULT };
