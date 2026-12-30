// Types, tables and error classes of docs/contracts/records.md. The document is the specification;
// this file is its TypeScript form. Implementing steps may add members, never rename or remove
// one. Safe for the browser: it imports types only.
import type { Actor, TenantDb, TenantReadTx, TenantWriteTx, ValidationIssue } from '@erp/db';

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
  'multiReference',
  'attachment',
  'orgUnit',
  'legalEntity',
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
  multiReference: info('jsonb', 'multiChoice', ['hasAny', 'hasAll'], ''),
  attachment: info('jsonb', 'multiChoice', ['hasAny', 'hasAll'], ''),
  orgUnit: info('uuid', 'id', ID_OPS, 'g'),
  legalEntity: info('uuid', 'id', ID_OPS, 'g'),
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
  /** `reference` and `multiReference`: the record type the value points to. */
  targetTypeId?: string;
  /**
   * No two live records of the type hold the same value. Only on `text`, `number`, `date`,
   * `email`, `phone`, `url` and `reference`; never together with `autoNumber`.
   */
  unique?: boolean;
  /** `reference` and `multiReference`: what happens when the target record is deleted. */
  onDelete?: 'clear' | 'block' | 'cascade';
  /** `text` only: the store numbers new records, `<prefix><number padded to digits>`. */
  autoNumber?: {
    prefix?: string;
    digits?: number;
    /**
     * A number pattern (docs/design/part-07.md 2.27); never together with `prefix` or `digits`.
     * `{ENTITY}`, `{FY}` and `{FYY}` need `perFieldId` to be a `required` `legalEntity` field.
     */
    pattern?: string;
    /** A `date` field of the type whose value the pattern's date parts read. */
    dateFieldId?: string;
    /** A `choice`, `reference` or `legalEntity` field of the type: one counter per value. */
    perFieldId?: string;
    /**
     * When the number is taken: `create` (the default), or `post` for the number of a document
     * (docs/design/part-15.md D8), which it gets when it is posted. The system field `number` of a
     * document table takes `post` only, and no other field takes it; it counts by the company and
     * the date of the document.
     */
    at?: 'create' | 'post';
  };
  /**
   * The value is computed by a formula; `type` is the result type, one of `text`, `number`,
   * `money`, `boolean`, `date`, `dateTime` (docs/design/part-07.md 2.20, 2.21). `stored: true`
   * keeps a value that reads other records in the record (mode `job`).
   */
  computed?: { formula: string; stored?: boolean };
  /** A formula that gives the value of a new record that has none. */
  defaultValue?: { formula: string };
  /** A boolean formula: the field is shown when it is true. */
  showWhen?: { formula: string };
  /** `orgUnit` only: `create` fills an empty value with the creator's primary unit (§6.8). */
  orgUnitDefault?: 'creator';
  /**
   * Classification tags (docs/design/part-12.md 2.12): 1 to `FIELD_TAGS_MAX` entries, each
   * matching `TAG_PATTERN`, each once. The store never reads them; tag rules (permissions) and the
   * device copy do. In a `SchemaView` of the configuration they are the field's effective tags:
   * sorted, and on a computed field the union with those of every field its formula reads.
   */
  tags?: string[];
}
/** The most tags of one field (docs/design/part-12.md 2.12). */
export const FIELD_TAGS_MAX = 20;
/** A tag: built in or the tenant's own, the shape of a short key. */
export const TAG_PATTERN = /^[a-z][a-z0-9_]{0,39}$/;
/** The tags every tenant has (docs/design/part-12.md 2.12); any other tag of `TAG_PATTERN` may be used too. */
export const BUILT_IN_TAGS = ['personal', 'financial', 'secret'] as const;
/** A rule of a record type: `check` is a boolean formula that must hold for a record to be saved. */
export interface RecordRuleDef {
  /** A lower-case UUID, unique within the type. */
  id: string;
  check: string;
  /** The configuration's language map; the store never reads it. */
  message: Record<string, string>;
  /** The field the message is shown at. */
  fieldId?: string;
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
  /** At most 50 (docs/design/part-07.md 4.6). */
  rules?: RecordRuleDef[];
}
/** The record types and fields a store works with. */
export interface SchemaView {
  types: RecordTypeDef[];
}

/**
 * One link-rule branch (design part 12, 2.9, 2.10): the records whose target through `field` (a
 * `reference` or `multiReference` field of the type) the same policy lets the caller read, by the
 * target type's `read` condition without its own branches, and on which `when` (absent: always)
 * holds. With `action: 'update'` the target must be one the caller may update too: its `read`
 * and its `update` condition both hold on it, as the store asks for an update (a line is allowed
 * through a parent the caller may change). An absent `action` and `'read'` mean the same; any
 * other value never allows.
 */
export interface AccessBranch {
  field: string;
  when?: Expr;
  action?: BranchAction;
}
/** The actions a link-rule branch may name. */
export const BRANCH_ACTIONS = ['read', 'update'] as const;
/** What a link-rule branch asks of its target: that the caller may read it, or update it. */
export type BranchAction = (typeof BRANCH_ACTIONS)[number];
export interface AccessRule {
  allow: boolean;
  /** With `allow: true`: only for the records on which it is true (or a branch of `via` holds). */
  when?: Expr;
  /**
   * Link rules. On a role (permissions.md §1.3): 1 to 20 `{ field }`, the action's own `when`
   * applying to each. On a policy (§2.2): the branches; a rule with `via` always has `when`, and
   * the allowed records are those on which `when` holds or any branch holds.
   */
  via?: AccessBranch[];
}
export interface TypePolicy {
  read: AccessRule;
  create: AccessRule;
  update: AccessRule;
  delete: AccessRule;
  /**
   * Named actions (permissions.md §1.3, §2.2; design part 12, 2.14), keyed by action key: the union
   * per key like the four actions. An absent `export` is `read`; any other absent key allows
   * nothing (`namedRule` of `@erp/permissions`).
   */
  actions?: Record<string, AccessRule>;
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
  /**
   * §6.2 (design part 12, 2.14): a named action, `export` for a CSV export; absent is `read`. The
   * list then holds the records on which `read` and this action both hold; a type on which the
   * action is not allowed is `ForbiddenError`. The cursor belongs to the action too.
   */
  action?: string;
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
  /**
   * A second grouping (records.md §6.7) with the rules of `groupBy`, which it needs: the groups
   * are then pairs of `key` and `key2`.
   */
  thenBy?: GroupBy;
  measures: Measure[];
  scope?: QueryScope;
  /**
   * For server code only (records.md §6.7): without it a `count` without `groupBy` stops at
   * 10,000. The API schema has no such key, so no request can set it.
   */
  exactCount?: boolean;
  /**
   * For server code only (records.md §6.7, design part-14 D9): each money entry also carries
   * `count` and, for `avg`, `sum`. The API schema has no such key, so no request can set it.
   */
  moneyCounts?: boolean;
}
export interface MoneyTotal {
  currency: string;
  amount: number;
  /** With `moneyCounts` only: the rows with a value in this currency. */
  count?: number;
  /** With `moneyCounts` on an `avg` only: the exact sum of those rows, in minor units. */
  sum?: number;
}
/** A count or a number total; `null` for an average of nothing; money per currency. */
export type MeasureValue = number | null | MoneyTotal[];
export interface TotalsGroup {
  /** The group value; a period is its first day `YYYY-MM-DD`; `null` for rows without a value. */
  key: string | number | boolean | null;
  /** The value of the second grouping, in the forms of `key`; present exactly with `thenBy`. */
  key2?: string | number | boolean | null;
  /** One per measure, in the order of the query. */
  values: MeasureValue[];
}
/** Why stored totals cannot answer a query, in the order the matcher checks. */
export type Advice = 'preparing' | 'behind' | 'scope' | 'filter' | 'group' | 'measure' | 'none';
export interface TotalsResult {
  groups: TotalsGroup[];
  /**
   * True when more than `TOTALS_GROUPS_MAX` groups (pairs with `thenBy`) exist and only the first
   * are returned.
   */
  truncated: boolean;
  /**
   * Present (true) only on a result without `groupBy` whose every `count` value is capped at
   * 10,000 (records.md §6.7): the number of rows is 10,000 or more.
   */
  capped?: true;
  /**
   * Present only on an answer from stored totals (permissions.md §5.2): the ISO instant up to which
   * every committed change is in it, at most 120 seconds ago; later changes may be in it too. Read
   * on the reporting copy (tenancy.md §4.1) the 120 seconds count from the copy's `asOf`, and the
   * instant is never later than it.
   */
  computedAt?: string;
  /**
   * Only with `RecordStoreDeps.explainTotals`, on a total computed live: why stored totals did not
   * answer. The reason alone: no value, count or field.
   */
  advice?: { reason: Advice };
}
export interface CreateInput {
  /** A lower-case UUID made by the caller with `newId()`; made by the store when absent. */
  id?: string;
  values: ValuesPatch;
  /**
   * The legal entity the save is made for, a lower-case UUID: what `RecordStoreDeps.systemValues`
   * may go by. It is no value of the record; a store without that hook ignores it (§6.8).
   */
  legalEntityId?: string;
  /**
   * A lower-case UUID made by the client per user action (records.md §6.14): the same id again,
   * from the same user for the same action and object, writes nothing and answers as the first.
   */
  commandId?: string;
}
export interface UpdateInput {
  expectedVersion: number;
  /** A patch: a key sets the field, `null` clears it, an absent field stays. */
  values: ValuesPatch;
  /** As `CreateInput.commandId` (records.md §6.14). */
  commandId?: string;
}
export interface RemoveInput {
  expectedVersion: number;
  /** As `CreateInput.commandId` (records.md §6.14). */
  commandId?: string;
}
/** `history`: the default and largest number of entries of a page (records.md §6.13). */
export const HISTORY_LIMIT_DEFAULT = 25;
export const HISTORY_LIMIT_MAX = 100;
/** What a write changed: field id to `[old, new]`, `null` for no value (records.md §6.12). */
export type FieldChanges = Record<string, [FieldValue | null, FieldValue | null]>;
/** Why a system write happened: a link of another record, or a number given by the store. */
export interface HistoryCause {
  kind: 'link' | 'number';
  typeId?: string;
  recordId?: string;
}
/**
 * One version of a record as the reader may see it now (records.md §6.13, permissions.md §3.9):
 * `changes` holds only fields of the type that the reader may see today.
 */
export interface HistoryEntry {
  /** The record's version after the write. */
  version: number;
  /** When the write happened, in the stored date-time form. */
  at: string;
  action: 'create' | 'update' | 'delete';
  /** `staff`: a staff id made the write (the id is never given); `system`: neither a user nor staff. */
  actor: { userId: string | null; staff: boolean; system: boolean };
  changes: FieldChanges;
  cause?: HistoryCause;
}
/** Newest first; `nextCursor` is absent exactly when no further entry follows. */
export interface HistoryPage {
  entries: HistoryEntry[];
  nextCursor?: string;
}
export interface HistoryOptions {
  /** The `nextCursor` of the page before. */
  cursor?: string;
  /** 1 to `HISTORY_LIMIT_MAX`; default `HISTORY_LIMIT_DEFAULT`. */
  limit?: number;
}
/** The options of `store.totals`. */
export interface TotalsOptions {
  /**
   * Computed now, never answered from the totals memory (design part-06 2.6): the browser asks so
   * for 5 seconds after its own write. Stored totals (`RecordStoreDeps.rollups`) may still answer,
   * but only when no change of the type is waiting to be added to them: they then hold every
   * committed change, that write included; on the reporting copy, every change committed up to the
   * copy's `asOf`. Without a memory and stored totals every total is computed anyway.
   */
  fresh?: boolean;
}
/** The tenant's highest known change tick (`FeedHeads.headOf`); null when none is known. */
export type TotalsHead = bigint | null;
/**
 * The totals memory (`createTotalsMemory`, `store/totals-memory.ts`; design part-06 2.6): results
 * per key, which `store/totals.ts` builds. Shared between stores only through the key.
 */
export interface TotalsMemory {
  /** The kept result of `key`, or undefined when there is none or it is stale (it is dropped). */
  read(key: string, head: TotalsHead): TotalsResult | undefined;
  /** Keeps `result` under `key`, written at the tenant's `head`. */
  write(key: string, head: TotalsHead, result: TotalsResult): void;
  /**
   * The kept result of `key`; else the computation of `key` already in flight; else `compute()`,
   * kept under `key` at `head` when it succeeds. A failure is not kept; every waiter gets it.
   */
  run(key: string, head: TotalsHead, compute: () => Promise<TotalsResult>): Promise<TotalsResult>;
  /**
   * Forgets every kept result whose key starts with `prefix`, and keeps nothing of the
   * computations of such keys in flight (their waiters still get their result).
   */
  forget(prefix: string): void;
  /** Forgets every kept result (`forget('')`). */
  clear(): void;
  /** The number of kept entries, stale ones included until they are read. */
  readonly size: number;
}
/** `RecordStoreDeps.totals`: the memory a store keeps its totals in, and what keys them. */
export interface RecordStoreTotals {
  memory: TotalsMemory;
  /** The tenant's head now, from memory only (never a statement). */
  head: () => TotalsHead;
  /** The configuration version the store's schema and policy were resolved from; in the key. */
  version: number;
}
export interface RecordStore {
  list(q: ListQuery): Promise<ListResult>;
  get(typeId: string, id: string): Promise<RecordRow | null>;
  /**
   * records.md §6.7. With `RecordStoreDeps.totals` an equal total of a caller with an equal key
   * may come from memory (at most 60 s old), and with `RecordStoreDeps.rollups` a total may come
   * from stored totals (`computedAt`); `fresh: true` is as `TotalsOptions.fresh` says.
   */
  totals(q: TotalsQuery, options?: TotalsOptions): Promise<TotalsResult>;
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
  /**
   * records.md §6.13: the versions of a record the caller may read, newest first, each cut to the
   * fields the caller may see now. An unknown or unreadable record is `NotFoundError`.
   */
  history(typeId: string, id: string, options?: HistoryOptions): Promise<HistoryPage>;
  /**
   * records.md §6.16 (design part 12, 2.14): whether the caller may do `action` (one of the four
   * actions or a named key such as `export`). Without `recordId`, on the type; with it, on that
   * record, which must exist and be readable by the caller. A named action always needs `read`.
   * An unknown type is `NotFoundError`; every other refusal is `false`.
   */
  allows(typeId: string, action: string, recordId?: string): Promise<boolean>;
  /**
   * records.md §1.9, docs/design/part-07.md 2.21, 4.7: for at most `GET_MANY_IDS_MAX` ids, the
   * values of the type's fields computed on read (`read`), and of its `job` fields that are not
   * ready (their stored value, `stale: true`), of the records the caller may read, computed under
   * the caller's permissions. All of them, or those among `fieldIds`; an id the caller may not
   * read is absent, and a field hidden from the caller is never computed nor answered.
   */
  computed(typeId: string, ids: string[], fieldIds?: string[]): Promise<ComputedValues>;
  /**
   * records.md §1.9, docs/design/part-07.md 4.7, 10.3: recomputes now, as the system, the `job`
   * fields (values from other records) of the records among `ids` (at most `GET_MANY_IDS_MAX`)
   * that the caller may read (`getMany`), with the `save` fields that read them, in one
   * `commitChange`. Ids the caller may not read are skipped without a sign; more than 200 ids is
   * a `ValidationError`. No version, history row or `record.*` event. A record that still counts
   * a source moved to one of them in a stored rollup is recomputed in the same change.
   */
  recompute(typeId: string, ids: string[]): Promise<void>;
}
/**
 * One value of `RecordStore.computed`: `null` for no value; `partial` when something the reader
 * may not see was left out of its inputs; `error` the formula's evaluation error; `stale` for the
 * stored value of a `job` field that is being recalculated.
 */
export interface ComputedValue {
  value: FieldValue | null;
  partial: boolean;
  error?: string;
  stale?: boolean;
}
/** `RecordStore.computed`: record id to field id to its value. */
export type ComputedValues = Record<string, Record<string, ComputedValue>>;
export interface RecordStoreDeps {
  db: TenantDb;
  schema: SchemaView;
  policy: AccessPolicy;
  actor: Actor;
  /** The clock behind the variable `now`; default `() => new Date()`. */
  now?: () => Date;
  /**
   * Runs first in the transaction of `create`, `update`, `remove` and the hand-over of a record
   * (§6.17), not of `recompute`, before anything is locked or claimed; what it throws refuses the
   * write and reaches the caller, and nothing is written. For a caller that must know, in the write
   * itself, that what this store was built from still holds (`records.importCsv`).
   */
  beforeWrite?: (tx: TenantWriteTx) => Promise<void>;
  /**
   * The values of system fields the server gives a new record (§6.8). `create` calls it once, in its
   * transaction, after the permission check and once the sent values are sound; never `update`. It
   * answers values by field id, of system fields of `type` alone (any other id is an
   * `InvalidChangeError`), or null for none; they are validated, written and recorded like any other
   * value. What it throws refuses the create. `input` is as the caller sent it: a hook never takes a
   * system value from `input.values`.
   */
  systemValues?: (
    tx: TenantReadTx,
    type: RecordTypeDef,
    input: CreateInput,
  ) => Promise<Values | null>;
  /**
   * The creator's primary org unit, for `orgUnitDefault: 'creator'` (§6.8): an id, `null` when
   * the user has none, absent when the caller did not load it (the store then reads it).
   */
  actorOrgUnitId?: string | null;
  /**
   * The totals memory (design part-06 2.6); absent: every total is computed. Given only by a
   * request of a tenant with `changes.feed` that is not a preview.
   */
  totals?: RecordStoreTotals;
  /**
   * `store.totals` may be answered from stored totals (`totals.rollups`, permissions.md §5.2);
   * absent: always computed live. What a save, a rule or a formula reads is always computed live.
   * It holds on a reporting handle too, where `computedAt` is never later than the copy's `asOf`.
   */
  rollups?: boolean;
  /**
   * With `rollups`: a total computed live says in `advice` why stored totals did not answer, on a
   * type that has some or is large enough for them; for the builder's preview only.
   */
  explainTotals?: boolean;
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
  /**
   * After a refused merge (§6.9, §6.11): the sorted ids of the fields this save and a save since
   * its `expectedVersion` both changed. Only fields the caller sent and may write; absent otherwise.
   */
  declare readonly fields?: string[];
  constructor(
    readonly current: RecordRow,
    message = 'the record was changed by someone else',
    fields?: string[],
  ) {
    super(message);
    this.name = 'ConflictError';
    if (fields !== undefined) this.fields = fields;
  }
}

/**
 * records.md §6.10, §6.11: a `remove` refused because a live record points at the record through a
 * field with `onDelete: 'block'`. It names nothing of the pointing record, which the caller may not
 * be allowed to see.
 */
export class ReferencedError extends Error {
  readonly code = 'REFERENCED';
  constructor(message = 'another record points at this record') {
    super(message);
    this.name = 'ReferencedError';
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
