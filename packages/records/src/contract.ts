// Types, tables and error classes of docs/contracts/records.md. The document is the specification;
// this file is its TypeScript form. Implementing steps may add members, never rename or remove
// one. Safe for the browser: it imports types only.
import type { Actor, TenantDb, ValidationIssue } from '@erp/db';

// ---------- field types (records.md §2) ----------

export const FIELD_TYPE_KEYS = [
  'text',
  'longText',
  'number',
  'money',
  'date',
  'dateTime',
  'boolean',
  'choice',
  'multiChoice',
  'reference',
  'user',
  'email',
  'phone',
  'url',
] as const;
export type FieldTypeKey = (typeof FIELD_TYPE_KEYS)[number];

/** `money` is a `bigint` column `<column>` plus a `text` column `<column>_currency`. */
export type ColumnKind =
  | 'text'
  | 'numeric'
  | 'money'
  | 'date'
  | 'timestamptz'
  | 'boolean'
  | 'jsonb'
  | 'uuid';
/** Values are compared only within one class (§4.3). */
export type FieldClass =
  | 'text'
  | 'number'
  | 'money'
  | 'date'
  | 'dateTime'
  | 'boolean'
  | 'choice'
  | 'multiChoice'
  | 'id';
export type CompareOp = 'eq' | 'ne' | 'lt' | 'lte' | 'gt' | 'gte' | 'contains' | 'startsWith';
export type ListOp = 'in' | 'hasAny' | 'hasAll';
export type FieldOp = CompareOp | ListOp;

export interface FieldTypeInfo {
  kind: ColumnKind;
  class: FieldClass;
  /** Operators besides `empty`, which every type has. */
  ops: readonly FieldOp[];
  sortable: boolean;
  /** May be the `field` of a `GroupBy` without a period. */
  groupable: boolean;
  /** May be grouped by a period. */
  periods: boolean;
  /** May be the field of a `sum` or `avg` measure. */
  totalable: boolean;
}

const TEXT_OPS = ['eq', 'ne', 'in', 'contains', 'startsWith'] as const;
const ORDER_OPS = ['eq', 'ne', 'lt', 'lte', 'gt', 'gte'] as const;
const ID_OPS = ['eq', 'ne', 'in'] as const;
const info = (
  kind: ColumnKind,
  cls: FieldClass,
  ops: readonly FieldOp[],
  flags: string,
): FieldTypeInfo => ({
  kind,
  class: cls,
  ops,
  sortable: flags.includes('s'),
  groupable: flags.includes('g'),
  periods: flags.includes('p'),
  totalable: flags.includes('t'),
});
/** The table of records.md §2.1. Flags: s sortable, g groupable, p periods, t totalable. */
export const FIELD_TYPES: Readonly<Record<FieldTypeKey, FieldTypeInfo>> = {
  text: info('text', 'text', TEXT_OPS, 'sg'),
  longText: info('text', 'text', ['contains', 'startsWith'], ''),
  number: info('numeric', 'number', [...ORDER_OPS, 'in'], 'sgt'),
  money: info('money', 'money', ORDER_OPS, 'st'),
  date: info('date', 'date', [...ORDER_OPS, 'in'], 'sgp'),
  dateTime: info('timestamptz', 'dateTime', [...ORDER_OPS, 'in'], 'sp'),
  boolean: info('boolean', 'boolean', ['eq', 'ne'], 'sg'),
  choice: info('text', 'choice', ID_OPS, 'sg'),
  multiChoice: info('jsonb', 'multiChoice', ['hasAny', 'hasAll'], ''),
  reference: info('uuid', 'id', ID_OPS, 'g'),
  user: info('uuid', 'id', ID_OPS, 'g'),
  email: info('text', 'text', TEXT_OPS, 'sg'),
  phone: info('text', 'text', TEXT_OPS, 'sg'),
  url: info('text', 'text', TEXT_OPS, 'sg'),
};

/** The system values of every record: a field name, its column and the type it behaves as (§2.5). */
export const SYSTEM_FIELDS = {
  id: { column: 'id', type: 'reference' },
  ownerId: { column: 'owner_id', type: 'user' },
  createdAt: { column: 'created_at', type: 'dateTime' },
  createdBy: { column: 'created_by', type: 'user' },
  updatedAt: { column: 'updated_at', type: 'dateTime' },
  updatedBy: { column: 'updated_by', type: 'user' },
  version: { column: 'version', type: 'number' },
} as const satisfies Record<string, { column: string; type: FieldTypeKey }>;
export type SystemFieldName = keyof typeof SYSTEM_FIELDS;
/** The id of a custom field, or the name of a system field. Never a short key. */
export type FieldRef = string;

/** Whole minor units and an ISO 4217 code: `{ amount: 1050, currency: 'EUR' }` is 10.50 EUR. */
export interface Money {
  amount: number;
  currency: string;
}
/** A stored value (§2.1). A field without a value has no entry; `null` is never stored. */
export type FieldValue = string | number | boolean | Money | string[];
/** Keyed by field id. */
export type Values = Record<string, FieldValue>;
/** Keyed by field id; `null` clears the field. */
export type ValuesPatch = Record<string, FieldValue | null>;

export type ValueIssueCode =
  | 'invalid_type'
  | 'invalid_format'
  | 'too_long'
  | 'out_of_range'
  | 'unknown_option';
export type NormalizeResult =
  | { ok: true; value: FieldValue | null }
  | { ok: false; code: ValueIssueCode };
/** Result of `validateValues`: `path` of an issue is the field id as it was given. */
export interface ValuesResult {
  values: ValuesPatch;
  issues: ValidationIssue[];
}

// ---------- schema (records.md §3) ----------

export type StorageKind = 'json' | 'table';
export interface ChoiceOption {
  id: string;
}
export interface FieldDef {
  /** Permanent: a lower-case UUID. Record data is keyed by it. */
  id: string;
  /** Unchangeable short key, `^[a-z][a-z0-9_]{0,39}$`, unique within the type. */
  key: string;
  type: FieldTypeKey;
  required?: boolean;
  /** Asks storage to keep the field fast to filter, sort and group; never changes a result. */
  indexed?: boolean;
  /** `table` storage: the column that holds the value; without it the value is in `extra`. */
  column?: string;
  /** `choice` and `multiChoice`: the options in their order. */
  options?: ChoiceOption[];
  /** `reference`: the record type the value points to. */
  targetTypeId?: string;
}
export interface RecordTypeDef {
  id: string;
  /** Unchangeable short key, unique within the schema. */
  key: string;
  storage: StorageKind;
  /** `table` storage: the table in schema `tenant`. */
  table?: string;
  /** A text-class field whose value is the label of a record (`store.labels`). */
  labelFieldId?: string;
  fields: FieldDef[];
}
/** The record types and fields a store works with. */
export interface SchemaView {
  types: RecordTypeDef[];
}

export interface AccessRule {
  allow: boolean;
  /** With `allow: true`: only for the records on which it is true. */
  when?: Expr;
}
export interface TypePolicy {
  read: AccessRule;
  create: AccessRule;
  update: AccessRule;
  delete: AccessRule;
  /** Field ids. */
  hidden: string[];
  /** Field ids. */
  readonly: string[];
}
export interface AccessPolicy {
  /** Keyed by record type id. A type without an entry (and without `all`) allows nothing. */
  types: Record<string, TypePolicy>;
  /** The policy of every type that has no entry; only `systemPolicy()` sets it. */
  all?: TypePolicy;
}

// ---------- records ----------

/** A record as callers see it. Date-times are ISO strings in UTC ending in `Z`. */
export interface RecordRow {
  id: string;
  typeId: string;
  ownerId: string | null;
  createdAt: string;
  createdBy: string | null;
  updatedAt: string;
  updatedBy: string | null;
  /** 1 after create; every update and the soft delete add 1. */
  version: number;
  values: Values;
}

// ---------- expressions (records.md §4) ----------

export type Literal = string | number | boolean | Money;
export type VarName = 'user.id' | 'now' | 'today' | `page.${string}` | `vars.${string}`;
export type Operand = { field: FieldRef } | { value: Literal } | { var: VarName };
export type ExprNode =
  | { op: 'and' | 'or'; args: ExprNode[] }
  | { op: 'not'; arg: ExprNode }
  | { op: CompareOp; left: Operand; right: Operand }
  | { op: ListOp; left: Operand; right: Operand[] }
  | { op: 'empty'; arg: Operand };
export interface Expr {
  v: 1;
  root: ExprNode;
}
export const EXPR_VERSION = 1;
export const EXPR_MAX_DEPTH = 10;
export const EXPR_MAX_NODES = 200;

export type ScopeValue = Literal | null;
export interface Scope {
  user: { id: string | null };
  /** The instant of evaluation, in the stored date-time form. */
  now: string;
  /** `YYYY-MM-DD`; the UTC date of `now` when absent. */
  today?: string;
  page?: Record<string, ScopeValue>;
  vars?: Record<string, ScopeValue>;
}
/** The record an expression is evaluated on in the browser. */
export interface ExprRecord {
  type: RecordTypeDef;
  row: Partial<Omit<RecordRow, 'values'>> & { values: Values };
}

/** What `fieldSql` returns: SQL over the row alias `r`, of the SQL type of the field's kind. */
export interface FieldSql {
  type: FieldTypeKey;
  /** `money`: the amount (`bigint`). */
  sql: string;
  /** `money` only: the currency code (`text`). */
  currencySql?: string;
  /** The definition of a custom field; absent for a system field. */
  field?: FieldDef;
}
/** Throws `ExprError('unknown_field')` for a field the caller may not use. */
export type FieldResolver = (ref: FieldRef) => FieldSql;
export interface CompileOptions {
  /** Number of the first placeholder; default 1. */
  firstParam?: number;
}
export interface CompiledExpr {
  /** A boolean SQL expression, true exactly for the rows on which the expression is true. */
  sql: string;
  /** `params[i]` belongs to placeholder `$<firstParam + i>`. */
  params: unknown[];
}

export type ExprErrorReason =
  | 'invalid_shape'
  | 'unsupported_version'
  | 'too_complex'
  | 'unknown_field'
  | 'operator_not_allowed'
  | 'type_mismatch';
/** Thrown by `parseExpr`, `evaluate`, `compileExpr` and `fieldSql` (§4.6). */
export class ExprError extends Error {
  readonly code = 'EXPR';
  constructor(
    readonly reason: ExprErrorReason,
    message: string = reason,
  ) {
    super(message);
    this.name = 'ExprError';
  }
}

// ---------- store (records.md §6) ----------

export const LIST_LIMIT_DEFAULT = 50;
export const LIST_LIMIT_MAX = 200;
export const SORT_KEYS_MAX = 3;
export const MEASURES_MAX = 10;
export const TOTALS_GROUPS_MAX = 1000;
export const LABEL_IDS_MAX = 200;
export const GET_MANY_IDS_MAX = 200;

export interface Sort {
  field: FieldRef;
  dir: 'asc' | 'desc';
}
export type Period = 'day' | 'week' | 'month' | 'quarter' | 'year';
export interface GroupBy {
  field: FieldRef;
  period?: Period;
}
export type Measure = { fn: 'count' } | { fn: 'sum' | 'avg'; field: FieldRef };
/** What a query may add to the scope of its filter; `user.id` and `now` come from the store. */
export type QueryScope = Pick<Scope, 'today' | 'page' | 'vars'>;
export interface ListQuery {
  typeId: string;
  filter?: Expr;
  sort?: Sort[];
  cursor?: string;
  limit?: number;
  scope?: QueryScope;
}
/** §6.13: on a guarded list that finished, the fields whose index would help it. */
export interface ListNotice {
  code: 'INDEX_SUGGESTED';
  /** Field ids, each once; only fields the query names and the caller can see. */
  fields: string[];
}
export interface ListResult {
  rows: RecordRow[];
  /** Null exactly when no row follows. */
  nextCursor: string | null;
  /** §6.13: present only on a guarded list that an index would help. */
  notice?: ListNotice;
}
export interface TotalsQuery {
  typeId: string;
  filter?: Expr;
  groupBy?: GroupBy;
  measures: Measure[];
  scope?: QueryScope;
  /**
   * For server code only (records.md §6.7): without it a `count` without `groupBy` stops at
   * 10,000. The API schema has no such key, so no request can set it.
   */
  exactCount?: boolean;
}
export interface MoneyTotal {
  currency: string;
  amount: number;
}
/** A count or a number total; `null` for an average of nothing; money per currency. */
export type MeasureValue = number | null | MoneyTotal[];
export interface TotalsGroup {
  /** The group value; a period is its first day `YYYY-MM-DD`; `null` for rows without a value. */
  key: string | number | boolean | null;
  /** One per measure, in the order of the query. */
  values: MeasureValue[];
}
export interface TotalsResult {
  groups: TotalsGroup[];
  /** True when more than `TOTALS_GROUPS_MAX` groups exist and only the first are returned. */
  truncated: boolean;
  /**
   * Present (true) only on a result without `groupBy` whose every `count` value is capped at
   * 10,000 (records.md §6.7): the number of rows is 10,000 or more.
   */
  capped?: true;
}
export interface CreateInput {
  /** A lower-case UUID made by the caller with `newId()`; made by the store when absent. */
  id?: string;
  values: ValuesPatch;
}
export interface UpdateInput {
  expectedVersion: number;
  /** A patch: a key sets the field, `null` clears it, an absent field stays. */
  values: ValuesPatch;
}
export interface RemoveInput {
  expectedVersion: number;
}
export interface RecordStore {
  list(q: ListQuery): Promise<ListResult>;
  get(typeId: string, id: string): Promise<RecordRow | null>;
  totals(q: TotalsQuery): Promise<TotalsResult>;
  labels(typeId: string, ids: string[]): Promise<Record<string, string>>;
  /**
   * permissions.md §5: the records among `ids` the caller may read, without hidden fields, in
   * the order of `ids`. The re-check for any copy of record data kept outside record storage.
   */
  getMany(typeId: string, ids: string[]): Promise<RecordRow[]>;
  create(typeId: string, input: CreateInput): Promise<RecordRow>;
  update(typeId: string, id: string, input: UpdateInput): Promise<RecordRow>;
  /** Soft delete. */
  remove(typeId: string, id: string, input: RemoveInput): Promise<void>;
}
export interface RecordStoreDeps {
  db: TenantDb;
  schema: SchemaView;
  policy: AccessPolicy;
  actor: Actor;
  /** The clock behind the variable `now`; default `() => new Date()`. */
  now?: () => Date;
}

export class NotFoundError extends Error {
  readonly code = 'NOT_FOUND';
  constructor(message = 'not found') {
    super(message);
    this.name = 'NotFoundError';
  }
}
/** A save based on an outdated version. `current` is the stored row as the caller may see it. */
export class ConflictError extends Error {
  readonly code = 'CONFLICT';
  constructor(
    readonly current: RecordRow,
    message = 'the record was changed by someone else',
  ) {
    super(message);
    this.name = 'ConflictError';
  }
}

/** Why the guard of §6.13 refused or stopped a query. */
export type QueryLimitCode = 'FILTER_NOT_INDEXED' | 'FILTER_INDEX_FILLING' | 'QUERY_TOO_SLOW';
export const QUERY_LIMIT_CODES = [
  'FILTER_NOT_INDEXED',
  'FILTER_INDEX_FILLING',
  'QUERY_TOO_SLOW',
] as const satisfies readonly QueryLimitCode[];
/**
 * §6.13: a `list` or `totals` on a large record type that the guard refused (`FILTER_NOT_INDEXED`:
 * an administrator can flag `field`; `FILTER_INDEX_FILLING`: `field` is flagged and its index is
 * not ready yet) or stopped after its time limit (`QUERY_TOO_SLOW`). It names a field, never a
 * count, and is the same whatever the caller may read; `field` is absent for `QUERY_TOO_SLOW`
 * when no index would help.
 */
export class QueryLimitError extends Error {
  // `declare`: no own property unless set, so `field` is absent, not undefined, without one.
  declare readonly field?: string;
  constructor(
    readonly code: QueryLimitCode,
    readonly typeId: string,
    field?: string,
  ) {
    super(
      code === 'QUERY_TOO_SLOW'
        ? 'the query took too long on a large record type'
        : code === 'FILTER_INDEX_FILLING'
          ? 'the index this query needs is being prepared'
          : 'this query on a large record type needs an indexed field',
    );
    this.name = 'QueryLimitError';
    if (field !== undefined) this.field = field;
  }
}

// ---------- test helpers of @erp/records/testing (records.md §7) ----------

/** System values of a row written by `insertRawRecord`; each has the default of §7.2. */
export interface RawRecordOptions {
  /** The schema that holds the type; default `sampleSchema()`. */
  schema?: SchemaView;
  id?: string;
  ownerId?: string | null;
  createdAt?: string;
  createdBy?: string | null;
  updatedAt?: string;
  updatedBy?: string | null;
  version?: number;
  deletedAt?: string | null;
}
