// Readiness of stored computed fields (docs/design/part-07.md 2.21, 2.22, 3.3, 4.7 "Reads"). A
// stored computed field (mode `save` or `job`) is ready when its row of `tenant.computed_fields`
// has the hash of the current formula (`formulaHash` of `plansOf`) and state `ready`. Until then
// nothing filters, sorts, groups or totals on it (`FieldNotReadyError`), and a read shows the
// value of a `save` field computed from the row just read (`overlayFilling`). A field computed on
// read (`read`) has no stored value: the resolver of a query treats it as a field the type does
// not have. Every statement here runs on the tenant transaction it is given.
//
// Rules (design 2.24, 4.7; records.md §6.8, §6.9): `checkRules` reads the inputs of a type's
// rules as the system, through `systemReader`.
//
// Values from other records (design 2.21, 2.25, 3.3; records.md §1.9): `computeJobValues` computes
// and stores `job` fields as the system, through `systemReader`, and keeps `tenant.formula_links`;
// `recomputeJobs` is `RecordStore.recompute`. Rules and `job` values are the only uses of
// `systemPolicy()` here.
//
// Computed on read (design 2.21, 4.7; records.md §1.9): `readComputed` evaluates the `read`
// fields of the records the caller may read, through the caller's own store and policy.
import {
  type Change,
  commitChange,
  currentTenantStorage,
  type OutboxEvent,
  type SqlRunner,
  type TenantDb,
  type TenantReadTx,
  type TenantWriteTx,
  ValidationError,
  type ValidationIssue,
} from '@erp/db';
import type { Need } from '@erp/formula';
import { evaluatePlan } from '@erp/formula/eval';
import {
  type ComputedValue,
  type Expr,
  ExprError,
  type ExprNode,
  FIELD_TYPES,
  type FieldDef,
  type FieldValue,
  GET_MANY_IDS_MAX,
  LIST_LIMIT_MAX,
  type Money,
  QueryLimitError,
  type RecordRow,
  type RecordStore,
  type RecordTypeDef,
  type SchemaView,
  type Values,
} from '../contract.ts';
import { evalOnRecords } from '../formula/load.ts';
import { formulaHash, plansOf, type TypeFormulaPlans } from '../formula/plans.ts';
import { rowContext } from '../formula/row.ts';
import { currencyDigits, fromFValue } from '../formula/values.ts';
import { systemPolicy } from '../system.ts';
import {
  getMany,
  type ReadAccess,
  readAccessOrNull,
  rowColumns,
  type StoreContext,
  tableOf,
  toRow,
  typeOf,
  UUID,
} from './get.ts';
import { maintainIndex } from './index-entries.ts';
import type { SystemWriteContext } from './links.ts';
import { list } from './list.ts';
import { sameValue } from './merge.ts';
import { syncSearchIndex } from './search.ts';
import { totals } from './totals.ts';

/** Where a query names a field that is not ready (records.md §2.4). */
export type NotReadyPath = 'filter' | 'sort' | 'groupBy' | 'measures';

/**
 * A filter, sort, grouping or measure on a stored computed field that is being recalculated
 * (records.md §2.4). A `ValidationError` with the one issue `{ path, code: 'field_not_ready' }`,
 * so every caller that maps `ValidationError` answers it without a change.
 */
export class FieldNotReadyError extends ValidationError {
  readonly fieldId: string;
  constructor(fieldId: string, path: NotReadyPath = 'filter') {
    super([{ path, code: 'field_not_ready' }], 'field not ready');
    this.name = 'FieldNotReadyError';
    this.fieldId = fieldId;
  }
  /** The same refusal at another place of the query. */
  at(path: NotReadyPath): FieldNotReadyError {
    return new FieldNotReadyError(this.fieldId, path);
  }
}

/** A transaction of the tenant: a read or a write one. */
type TenantTx = SqlRunner & { readonly tenantId: string };

/**
 * Positive answers, per published version: the schema object is the generation (a new version
 * is a new object), so a rollback A to B to A, whose row is `filling` again with hash A, is
 * never answered from the entry of the first A. Keyed inside by tenant, field and hash.
 */
const readyCache = new WeakMap<SchemaView, Set<string>>();

const typePlans = (schema: SchemaView, typeId: string): TypeFormulaPlans | undefined =>
  plansOf(schema).types.get(typeId);

/** The stored computed fields (`save` and `job`) of a type, in the order of its plans. */
function storedFieldsOf(schema: SchemaView, type: RecordTypeDef): string[] {
  const plans = typePlans(schema, type.id);
  if (plans === undefined) return [];
  const out: string[] = [];
  for (const [id, p] of plans.computed) if (p.mode !== 'read') out.push(id);
  return out;
}

/** The fields of a type computed on read. */
function readFieldsOf(schema: SchemaView, type: RecordTypeDef): Set<string> {
  const plans = typePlans(schema, type.id);
  const out = new Set<string>();
  if (plans === undefined) return out;
  for (const [id, p] of plans.computed) if (p.mode === 'read') out.add(id);
  return out;
}

interface Pending {
  fieldId: string;
  hash: string;
  key: string;
}

/** The fields among `fieldIds` (stored computed fields) whose positive answer is not cached. */
function uncached(ctx: StoreContext, fieldIds: readonly string[]): Pending[] {
  const plans = plansOf(ctx.schema);
  const known = readyCache.get(ctx.schema);
  const out: Pending[] = [];
  for (const fieldId of fieldIds) {
    const hash = formulaHash(plans, fieldId);
    if (hash === undefined) continue;
    const key = `${ctx.db.tenantId}|${fieldId}|${hash}`;
    if (known?.has(key) !== true) out.push({ fieldId, hash, key });
  }
  return out;
}

/** Reads the rows of `pending` once; caches the ready ones and answers the others. */
async function notReadyAmong(
  ctx: StoreContext,
  tx: TenantTx,
  pending: readonly Pending[],
): Promise<Set<string>> {
  const out = new Set<string>();
  if (pending.length === 0) return out;
  const rows = await tx.query<{ field_id: string; formula_hash: string; state: string }>(
    `select c.field_id::text as field_id, c.formula_hash, c.state from tenant.computed_fields c
      where c.tenant_id = $1::uuid and c.field_id = any($2::uuid[])`,
    [tx.tenantId, pending.map((p) => p.fieldId)],
  );
  const byField = new Map(rows.map((r) => [r.field_id, r]));
  let known = readyCache.get(ctx.schema);
  for (const p of pending) {
    const row = byField.get(p.fieldId);
    if (row !== undefined && row.formula_hash === p.hash && row.state === 'ready') {
      if (known === undefined) {
        known = new Set();
        readyCache.set(ctx.schema, known);
      }
      known.add(p.key);
    } else {
      out.add(p.fieldId);
    }
  }
  return out;
}

/** The stored computed fields among `fieldIds` that are not ready; no query when all are cached. */
async function notReadyOf(
  ctx: StoreContext,
  tx: TenantTx,
  fieldIds: readonly string[],
): Promise<Set<string>> {
  return notReadyAmong(ctx, tx, uncached(ctx, fieldIds));
}

/**
 * True when SQL may use the values of `fieldId` of `type`: at once for a field without a stored
 * formula (no `computed`, or mode `read`); otherwise when its row of `computed_fields` has the
 * hash of the current formula and state `ready`. A positive answer is cached for the process.
 */
export async function fieldReady(
  ctx: StoreContext,
  tx: TenantTx,
  type: RecordTypeDef,
  fieldId: string,
): Promise<boolean> {
  if (!storedFieldsOf(ctx.schema, type).includes(fieldId)) return true;
  return !(await notReadyOf(ctx, tx, [fieldId])).has(fieldId);
}

/** What the resolver of one query knows of a type's computed fields. */
export interface Readiness {
  /** Fields computed on read: unknown to filters, sorting, grouping and totals. */
  read: ReadonlySet<string>;
  /** Stored computed fields that are not ready. */
  notReady: ReadonlySet<string>;
}

/**
 * The readiness of a type's computed fields for one query, read once before the query is
 * resolved (the resolver is synchronous). A type without stored computed fields, or whose fields
 * are all cached as ready, costs no query.
 */
export async function readinessOf(ctx: StoreContext, type: RecordTypeDef): Promise<Readiness> {
  const read = readFieldsOf(ctx.schema, type);
  const pending = uncached(ctx, storedFieldsOf(ctx.schema, type));
  const notReady =
    pending.length === 0
      ? new Set<string>()
      : await ctx.db.read((tx) => notReadyAmong(ctx, tx, pending));
  return { read, notReady };
}

/**
 * The read access whose resolver answers a `read` field as a field the type does not have
 * (`unknown_field`, the message of `fieldSql`) and throws `FieldNotReadyError` for a stored
 * computed field that is not ready. A hidden field stays `unknown_field` either way: the access's
 * own resolver is asked first.
 */
export function withReadiness(access: ReadAccess, readiness: Readiness): ReadAccess {
  if (readiness.read.size === 0 && readiness.notReady.size === 0) return access;
  return {
    ...access,
    resolve: (ref) => {
      if (readiness.read.has(ref)) throw new ExprError('unknown_field', 'unknown field');
      const f = access.resolve(ref);
      if (readiness.notReady.has(ref)) throw new FieldNotReadyError(ref);
      return f;
    },
  };
}

interface RawValues {
  id: string;
  vals: Record<string, unknown> | null;
}

/**
 * For `save` fields of `type` that are not ready, replaces the stored value of each row by the
 * value computed from the row: evaluated from the full stored values (read again here, hidden
 * fields included), in dependency order, then cut to the fields the reader may see, so a hidden
 * input never shows. An evaluation error gives no value (design 2.26). `rows` are the rows of a
 * read of the store (after `toRow`); the result is in the same order.
 */
export async function overlayFilling(
  ctx: StoreContext,
  tx: TenantTx,
  type: RecordTypeDef,
  rows: RecordRow[],
): Promise<RecordRow[]> {
  if (rows.length === 0) return rows;
  const plans = typePlans(ctx.schema, type.id);
  if (plans === undefined || plans.order.length === 0) return rows;
  const notReady = await notReadyOf(ctx, tx, plans.order);
  const filling = plans.order.filter((id) => notReady.has(id));
  if (filling.length === 0) return rows;
  const access = readAccessOrNull(ctx, type);
  if (access === null) return rows;
  // The fields of `filling` the reader may see; the others are never written into a row.
  const shown = new Set(
    Object.keys(access.values(Object.fromEntries(filling.map((id) => [id, 0])))),
  );
  if (shown.size === 0) return rows;

  const full = await tx.query<RawValues & Record<string, unknown>>(
    `select ${rowColumns(type)} from ${tableOf(type)} r
      where r.type_id = $1::uuid and r.id = any($2::uuid[])`,
    [type.id, rows.map((r) => r.id)],
  );
  const stored = new Map(full.map((r) => [r.id, r.vals ?? {}]));
  const fields = new Map<string, FieldDef>(type.fields.map((f) => [f.id, f]));
  const now = ctx.now();
  const base = {
    now,
    today: now.toISOString().slice(0, 10),
    timeZone: 'UTC',
    userId: ctx.actor.userId,
    currencyDigits,
  };
  return rows.map((row) => {
    const values = stored.get(row.id);
    if (values === undefined) return row;
    const whole: RecordRow = { ...row, values: { ...values } as RecordRow['values'] };
    const out = { ...row.values };
    for (const fieldId of filling) {
      const field = fields.get(fieldId);
      const plan = plans.computed.get(fieldId)?.plan;
      if (field === undefined || plan === undefined) continue;
      let value: ReturnType<typeof fromFValue>;
      try {
        const r = evaluatePlan(plan, rowContext(type, whole, base));
        value = r.error === undefined ? fromFValue(field, r.value) : undefined;
      } catch {
        value = undefined;
      }
      // A later `save` field reads the new value, as a save computes it.
      if (value === undefined) delete whole.values[fieldId];
      else whole.values[fieldId] = value;
      if (!shown.has(fieldId)) continue;
      if (value === undefined) delete out[fieldId];
      else out[fieldId] = value;
    }
    return { ...row, values: out };
  });
}

// ---------- Stored at save (design 2.21, 2.26, 4.7; records.md §6.8, §6.9) ----------

/** A field whose value is a formula's (any mode): its sent value is never taken. */
const isComputed = (field: FieldDef): boolean =>
  field.computed !== undefined && field.computed !== null;

/**
 * `values` without the keys of the computed fields of `type` (any mode, a formula that does not
 * plan included): the store gives their values, so a sent value is dropped before validation,
 * like the value of a locked field, also for a caller with `systemPolicy()`.
 */
export function dropComputed<T>(type: RecordTypeDef, values: T): T {
  if (values === null || typeof values !== 'object' || Array.isArray(values)) return values;
  const computed = new Set(type.fields.filter(isComputed).map((f) => f.id));
  if (computed.size === 0) return values;
  return Object.fromEntries(
    Object.entries(values as Record<string, unknown>).filter(([id]) => !computed.has(id)),
  ) as T;
}

/** A field the store numbers: its value comes from its counter, never from a default. */
const isNumbered = (field: FieldDef): boolean =>
  field.autoNumber !== undefined && field.autoNumber !== null;

/**
 * `values` of a `create` of `type` with the default of each field that has a `defaultValue` plan
 * (`plansOf(...).defaults`) and no key in `values` (a sent `null` counts as sent), design
 * part-07 4.4 purpose `default` and 4.7; records.md §6.8; permissions.md §4.1. Each plan is
 * evaluated on the sent values only (own fields and volatile functions; `now` is `ctx.now()`,
 * `today` its UTC day, `timeZone` `UTC`, `userId` the actor's), never on another default. A result
 * is converted with `fromFValue`; an empty result or an evaluation error gives no default and no
 * error for the caller. Called on the values after the locked and computed keys were dropped, so
 * a field the creator may not write gets the configuration's value, never the caller's. A
 * numbered field takes no default (the store numbers it). `row` gives the system fields of the
 * new row a formula may read (`id`, `ownerId`, ...). Never used on `update`.
 */
export function applyDefaults<T>(
  ctx: ComputeContext,
  type: RecordTypeDef,
  values: T,
  row: { id?: string } = {},
): T {
  if (values === null || typeof values !== 'object' || Array.isArray(values)) return values;
  const plans = typePlans(ctx.schema, type.id);
  if (plans === undefined || plans.defaults.size === 0) return values;
  const sent = values as Record<string, unknown>;
  const now = ctx.now();
  const at = now.toISOString();
  const base = {
    now,
    today: at.slice(0, 10),
    timeZone: 'UTC',
    userId: ctx.actor.userId,
    currencyDigits,
  };
  const whole: RecordRow = {
    id: row.id ?? '',
    typeId: type.id,
    ownerId: ctx.actor.userId,
    createdAt: at,
    createdBy: ctx.actor.userId,
    updatedAt: at,
    updatedBy: ctx.actor.userId,
    version: 1,
    values: { ...sent } as Values,
  };
  const out: Record<string, unknown> = { ...sent };
  let added = false;
  for (const field of type.fields) {
    const plan = plans.defaults.get(field.id);
    if (plan === undefined || Object.hasOwn(sent, field.id)) continue;
    if (isComputed(field) || isNumbered(field)) continue;
    let value: FieldValue | undefined;
    try {
      const r = evaluatePlan(plan, rowContext(type, whole, base));
      value = r.error === undefined ? fromFValue(field, r.value) : undefined;
    } catch {
      // A sent value the language cannot read, or any other failure: no default.
      value = undefined;
    }
    if (value === undefined) continue;
    out[field.id] = value;
    added = true;
  }
  return (added ? out : values) as T;
}

/** What `computeStored` needs of its caller: the schema, the clock and the writing user. */
export interface ComputeContext {
  schema: SchemaView;
  now: () => Date;
  actor: { userId: string | null };
}

/** True when `type` has a `save` field, so a write computes before it writes. */
export function hasStored(schema: SchemaView, type: RecordTypeDef): boolean {
  return (typePlans(schema, type.id)?.order.length ?? 0) > 0;
}

/** True when `type` has a rule that plans, so a create or update checks it before it writes. */
export function hasRules(schema: SchemaView, type: RecordTypeDef): boolean {
  return (typePlans(schema, type.id)?.rules.length ?? 0) > 0;
}

/** The time of transaction `tx` in the stored date-time form of `created_at` and `updated_at`. */
export async function txTime(tx: SqlRunner): Promise<string> {
  const [row] = await tx.query<{ now: string }>(
    `select to_char(now() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as now`,
  );
  if (!row) throw new Error('the transaction time was not returned');
  return row.now;
}

/**
 * The values of the `save` fields of `type` for `row`, the row as it is written (every stored
 * value, hidden ones included): each plan evaluated in `order`, each later field reading the
 * values computed before it. A field without a result maps to `null` (its stored value is
 * removed); the evaluation error `currency_mix` throws `ValidationError`
 * `{ path: <field id>, code: 'currency_mix' }`; any other error (`div_zero`, `bad_date`, ...)
 * gives `null`. `job` and `read` fields are not touched. A `save` plan reads only its own record
 * and is never volatile, so it needs no load, and of the context only the clock and the user.
 *
 * `opts.system`: the caller is a system write of the store (`applyDeleteRules` with `clear`,
 * `fillNumbers`), which has nobody to refuse to and is retried by its job; there `currency_mix`
 * gives `null` like any other error, so one record whose inputs mix currencies cannot stop the
 * job for good (docs/DECISIONS.md, T07DS05a review).
 */
export function computeStored(
  ctx: ComputeContext,
  type: RecordTypeDef,
  row: RecordRow,
  opts: { system?: boolean } = {},
): Record<string, FieldValue | null> {
  const plans = typePlans(ctx.schema, type.id);
  if (plans === undefined || plans.order.length === 0) return {};
  const now = ctx.now();
  const base: EvalBase = {
    now,
    today: now.toISOString().slice(0, 10),
    timeZone: 'UTC',
    userId: ctx.actor.userId,
    currencyDigits,
  };
  return evaluateSave(type, row, plans, plans.order, base, opts.system === true);
}

/** The context of an evaluation: the clock, the user and the digits of each currency. */
type EvalBase = Parameters<typeof rowContext>[2];

/**
 * The evaluation of `computeStored`, for the `save` fields among `fieldIds` (in the order given,
 * which is `order` or a part of it): each reads the values computed before it; the other values
 * are those of `row`. `system`: `currency_mix` gives `null` instead of a refusal.
 */
function evaluateSave(
  type: RecordTypeDef,
  row: RecordRow,
  plans: TypeFormulaPlans,
  fieldIds: readonly string[],
  base: EvalBase,
  system: boolean,
): Record<string, FieldValue | null> {
  const out: Record<string, FieldValue | null> = {};
  const fields = new Map<string, FieldDef>(type.fields.map((f) => [f.id, f]));
  const whole: RecordRow = { ...row, values: { ...row.values } };
  for (const fieldId of fieldIds) {
    const field = fields.get(fieldId);
    const plan = plans.computed.get(fieldId);
    if (field === undefined || plan === undefined || plan.mode !== 'save') continue;
    const result = evaluatePlan(plan.plan, rowContext(type, whole, base));
    if (result.error === 'currency_mix' && !system) {
      throw new ValidationError([{ path: fieldId, code: 'currency_mix' }]);
    }
    const value = result.error === undefined ? fromFValue(field, result.value) : undefined;
    out[fieldId] = value ?? null;
    // A later `save` field reads the new value.
    if (value === undefined) delete whole.values[fieldId];
    else whole.values[fieldId] = value;
  }
  return out;
}

/**
 * The row a system write (`applyDeleteRules`, `fillNumbers`) leaves: the stored row `raw` of
 * `type` with `patch` over its values (a `null` removes the value), `updated_at` = `at`, no
 * updating user and the next version.
 */
export function systemRow(
  type: RecordTypeDef,
  raw: Parameters<typeof toRow>[1],
  patch: Record<string, FieldValue | null>,
  at: string,
): RecordRow {
  const values: Values = { ...(raw.vals ?? {}) };
  for (const [fieldId, value] of Object.entries(patch)) {
    if (value === null) Reflect.deleteProperty(values, fieldId);
    else values[fieldId] = value;
  }
  return {
    ...toRow(type, raw, { values: (v) => v }),
    updatedAt: at,
    updatedBy: null,
    version: Number(raw.version) + 1,
    values,
  };
}

/**
 * The values of `computed` that differ from the stored values `stored` (a removal only where a
 * value is stored), as a patch.
 */
export function changedComputed(
  stored: Values,
  computed: Record<string, FieldValue | null>,
): Record<string, FieldValue | null> {
  const out: Record<string, FieldValue | null> = {};
  for (const [fieldId, value] of Object.entries(computed)) {
    if (!sameValue(stored[fieldId] ?? null, value)) out[fieldId] = value;
  }
  return out;
}

const SET_IDENT = /^[a-z][a-z0-9_]{0,62}$/;
const SET_CASTS: Readonly<Record<string, string>> = {
  text: 'text',
  numeric: 'numeric',
  date: 'date',
  timestamptz: 'timestamptz',
  boolean: 'boolean',
};

/**
 * `SET` items of the system writes (`applyDeleteRules`, `fillNumbers`) for the computed values
 * `values` of a row of `type`: a column-backed value gets its column (money its amount and its
 * currency); the others are put into `json`, which the caller writes into `data` or `extra`
 * together with its own values. A computed field has a type of design 2.20, never a long text.
 */
export function computedSets(
  type: RecordTypeDef,
  values: Record<string, FieldValue | null>,
  params: unknown[],
  json: Record<string, unknown>,
): string[] {
  const sets: string[] = [];
  for (const [fieldId, value] of Object.entries(values)) {
    const field = type.fields.find((f) => f.id === fieldId);
    if (!field) throw new Error(`type ${type.key} has no field ${fieldId}`);
    const column = type.storage === 'table' ? field.column : undefined;
    if (column === undefined) {
      json[fieldId] = value;
      continue;
    }
    if (!SET_IDENT.test(column)) throw new Error(`field ${field.key} names no valid column`);
    if (field.type === 'money') {
      const money = value as Money | null;
      params.push(money ? money.amount : null);
      sets.push(`${column} = $${params.length}::bigint`);
      params.push(money ? money.currency : null);
      sets.push(`${column}_currency = $${params.length}::text`);
      continue;
    }
    const cast = SET_CASTS[FIELD_TYPES[field.type].kind];
    if (cast === undefined) throw new Error(`field ${field.key} has no computed type`);
    params.push(value);
    sets.push(`${column} = $${params.length}::${cast}`);
  }
  return sets;
}

// ---------- Recalculation (design 2.22, 2.23, 3.3, 4.7 "Jobs"; records.md §6.15) ----------

/** The most records one slice of `recalcComputed` computes (design 2.23). */
export const RECALC_PAGE_MAX = 500;
/** The event of a change whose computed values changed: `{ typeId, ids }` (design 2.23). */
export const FORMULA_VALUES_CHANGED = 'formula.values.changed';
/** The event of a change that made fields `ready`: `{ typeId, fieldIds }` (design 4.7). */
export const FORMULA_RECALCULATED = 'formula.recalculated';
/** The event of a slice that neither changed a value nor ended a field. */
export const FORMULA_RECALC_PROGRESS = 'formula.recalc.progress';
/** The error kept for a field when the failure gave no usable code. */
export const RECALC_ERROR_DEFAULT = 'recalc_failed';
const RECALC_REQUEST = 'formula.recalc';
const RECONCILE_REQUEST = 'formula.reconcile';
/** An error code as it may be kept: a short word, never a text that could hold a value. */
const ERROR_CODE = /^[A-Za-z0-9_.-]{1,64}$/;

/** The computed values one record gets: field id to the stored form, `null` removes the value. */
export interface ComputedChange {
  id: string;
  values: Record<string, FieldValue | null>;
}

type StoredRow = Parameters<typeof toRow>[1] & { vals: Values | null };

/**
 * Writes computed values as the system, inside the caller's write transaction `tx` (design 2.23;
 * records.md §6.15). Each change names a record of `type` and values of computed fields of
 * `type` only: any other key (a field that is not computed, or that `type` does not have) throws
 * before anything is read. Only live rows are written, each read `for update` first; of the
 * values, only those that differ from the stored ones are written (a `null` removes a stored
 * value), as columns, in `extra` or in `data` by the field's place. `version`, `updated_at` and
 * `updated_by` stay as they are; no history row and no `record.*` event is written. While the
 * tenant's records are `copying` to the split tables, a split row already copied at the same
 * version gets the new `data` too (the copy engine copies only a higher version). For each row
 * that changed, the search index and the record index follow its new values. Resolves to the ids
 * of the rows that changed, in the order of `changes`: the change that holds this call emits
 * `formula.values.changed { typeId, ids }` with them when there are any.
 */
export async function writeComputed(
  tx: TenantWriteTx,
  type: RecordTypeDef,
  changes: readonly ComputedChange[],
): Promise<string[]> {
  if (!Array.isArray(changes)) throw new TypeError('writeComputed: changes must be an array');
  const computed = new Set(type.fields.filter(isComputed).map((f) => f.id));
  for (const change of changes) {
    if (typeof change?.id !== 'string' || !UUID.test(change.id)) {
      throw new TypeError('writeComputed: a record id is not a lower-case UUID');
    }
    const values = change.values;
    if (values === null || typeof values !== 'object' || Array.isArray(values)) {
      throw new TypeError('writeComputed: values must be an object');
    }
    for (const fieldId of Object.keys(values)) {
      if (!computed.has(fieldId)) {
        throw new TypeError(`writeComputed: ${fieldId} is not a computed field of ${type.key}`);
      }
    }
  }
  const wanted = changes.filter((c) => Object.keys(c.values).length > 0);
  if (wanted.length === 0) return [];
  const rows = await tx.query<StoredRow & Record<string, unknown>>(
    `select ${rowColumns(type)} from ${tableOf(type)} r
      where r.type_id = $1::uuid and r.id = any($2::uuid[]) and r.deleted_at is null
      order by r.id
      for update of r`,
    [type.id, [...new Set(wanted.map((c) => c.id))]],
  );
  const stored = new Map<string, Values>(rows.map((r) => [r.id, r.vals ?? {}]));
  const data = type.storage === 'json' ? 'data' : 'extra';
  const copying = type.storage === 'json' && currentTenantStorage().records === 'copying';
  const changed: string[] = [];
  for (const change of wanted) {
    const before = stored.get(change.id);
    if (before === undefined) continue;
    const patch = changedComputed(before, change.values);
    if (Object.keys(patch).length === 0) continue;
    const params: unknown[] = [];
    const json: Record<string, unknown> = {};
    const sets = computedSets(type, patch, params, json);
    if (Object.keys(json).length > 0) {
      params.push(JSON.stringify(json));
      sets.push(`${data} = jsonb_strip_nulls(r.${data} || $${params.length}::jsonb)`);
    }
    const at = params.length;
    const [raw] = await tx.query<StoredRow & Record<string, unknown>>(
      `update ${tableOf(type)} as r set ${sets.join(', ')}
        where r.type_id = $${at + 1}::uuid and r.id = $${at + 2}::uuid and r.deleted_at is null
        returning ${rowColumns(type)}`,
      [...params, type.id, change.id],
    );
    if (!raw) continue;
    if (copying) {
      // While the online step 0250_records_split copies the tenant, the engine copies an old row
      // over its split row only when its version is higher; this write keeps the version, so a
      // split row the engine copied already gets the new `data` here (same version only, the
      // form the engine writes), or the tenant would read the older value once it is `split`.
      // Both rows are locked: the old one above, the split one by this update.
      await tx.query(
        `update tenant.records_v2 as v set data = r.data
           from tenant.records r
          where r.tenant_id = $1::uuid and r.id = $2::uuid
            and v.tenant_id = r.tenant_id and v.id = r.id and v.version = r.version`,
        [tx.tenantId, change.id],
      );
    }
    stored.set(change.id, raw.vals ?? {});
    await syncSearchIndex(tx, type, change.id, raw.vals ?? {});
    await maintainIndex(tx, type, change.id);
    if (!changed.includes(change.id)) changed.push(change.id);
  }
  return changed;
}

/** Thrown inside a change that finds nothing left to do: it is rolled back, nothing written. */
class NothingToDo extends Error {
  constructor() {
    super('nothing to do');
    this.name = 'NothingToDo';
  }
}

const systemActor = (ctx: SystemWriteContext, request: string) => ({
  userId: null,
  staffId: null,
  requestId: ctx.requestId ?? request,
});

const commitOf = (ctx: SystemWriteContext) =>
  ctx.commit ?? (<T>(change: Change<T>) => commitChange(ctx.db, change));

/** The `save` fields of a type with the hash of their current formula. */
function saveHashes(schema: SchemaView, typeId: string): Map<string, string> {
  const out = new Map<string, string>();
  const plans = plansOf(schema);
  for (const fieldId of plans.types.get(typeId)?.order ?? []) {
    const hash = formulaHash(plans, fieldId);
    if (hash !== undefined) out.set(fieldId, hash);
  }
  return out;
}

interface FillingRow {
  field_id: string;
  formula_hash: string;
  cursor: string | null;
  total: string | null;
}

/**
 * The rows of `computed_fields` in state `filling` of the fields of `hashes` (of type `typeId`)
 * that still carry the hash of their current formula, in field id order; `lock` reads them
 * `for update`. A row with another hash is left to the run its newer formula started.
 */
async function fillingRows(
  tx: SqlRunner & { readonly tenantId: string },
  typeId: string,
  hashes: ReadonlyMap<string, string>,
  lock: boolean,
): Promise<FillingRow[]> {
  const rows = await tx.query<FillingRow & Record<string, unknown>>(
    `select c.field_id::text as field_id, c.formula_hash, c.cursor::text as cursor,
            c.total::text as total
       from tenant.computed_fields c
      where c.tenant_id = $1::uuid and c.type_id = $2::uuid and c.state = 'filling'
        and c.field_id = any($3::uuid[])
      order by c.field_id${lock ? '\n      for update' : ''}`,
    [tx.tenantId, typeId, [...hashes.keys()]],
  );
  return rows.filter((r) => hashes.get(r.field_id) === r.formula_hash);
}

export interface RecalcInput {
  /** The record type whose `filling` fields are computed. */
  typeId: string;
  /** Records per slice: 1 to `RECALC_PAGE_MAX`. */
  limit: number;
}

export interface RecalcResult {
  /** True when a field is still `filling` after this slice: call again. */
  more: boolean;
}

interface Slice {
  fieldIds: string[];
  count: number;
  changed: string[];
  ready: string[];
  more: boolean;
}

/**
 * One slice of the recalculation of type `typeId` (design 2.22, 2.23; records.md §6.15), a system
 * write without a policy. The fields are the type's `save` fields whose row of `computed_fields`
 * is `filling` with the hash of the current formula of `ctx.schema`. In one `commitChange` (action
 * `formula.recalculated`, audit detail `{ typeId, fieldIds, count }`, no value): the rows of those
 * fields are read `for update`; up to `limit` live records after the smallest `cursor` are read in
 * `id` order `for update`, so a save waits for the slice or the slice reads the saved row; each
 * field is computed, in `order`, for the records above its own cursor, with the evaluation of
 * `computeStored` (`currency_mix` gives no value); the values that changed are written by
 * `writeComputed`; each field's `cursor` and `done` advance and `total` is set when it has none.
 * A field with no live record left after its cursor becomes `ready` with `finished_at` in the
 * same change. Events: `formula.values.changed { typeId, ids }` when a value changed,
 * `formula.recalculated { typeId, fieldIds }` when fields became ready, otherwise
 * `formula.recalc.progress { typeId, fieldIds, count }`. A type that is not in the schema, or has
 * no such field, writes nothing. `more` is true while a field is still `filling`.
 */
export async function recalcComputed(
  ctx: SystemWriteContext,
  input: RecalcInput,
): Promise<RecalcResult> {
  const { typeId, limit } = input ?? ({} as RecalcInput);
  if (!Number.isInteger(limit) || limit < 1 || limit > RECALC_PAGE_MAX) {
    throw new RangeError(`recalcComputed: limit is a whole number, 1 to ${RECALC_PAGE_MAX}`);
  }
  const nothing: RecalcResult = { more: false };
  if (typeof typeId !== 'string' || !UUID.test(typeId)) return nothing;
  const type = ctx.schema.types.find((t) => t.id === typeId);
  const plans = typePlans(ctx.schema, typeId);
  if (type === undefined || plans === undefined) return nothing;
  const hashes = saveHashes(ctx.schema, typeId);
  if (hashes.size === 0) return nothing;
  const pending = await ctx.db.read((tx) => fillingRows(tx, typeId, hashes, false));
  if (pending.length === 0) return nothing;

  const now = ctx.now ?? (() => new Date());
  const change: Change<Slice> = {
    actor: systemActor(ctx, RECALC_REQUEST),
    action: 'formula.recalculated',
    object: { kind: 'type', id: typeId },
    authorize: async () => {},
    validate: async () => {},
    apply: async (tx) => {
      const rows = await fillingRows(tx, typeId, hashes, true);
      if (rows.length === 0) throw new NothingToDo();
      // The table of a `json` type follows the tenant's storage state, read in the transaction.
      const table = tableOf(type);
      const cursors = new Map(rows.map((r) => [r.field_id, r.cursor]));
      const start = rows.some((r) => r.cursor === null)
        ? null
        : (rows.map((r) => r.cursor as string).sort()[0] as string);
      const records = await tx.query<StoredRow & Record<string, unknown>>(
        `select ${rowColumns(type)} from ${table} r
          where r.type_id = $1::uuid and r.deleted_at is null
            and ($2::uuid is null or r.id > $2::uuid)
          order by r.id
          limit $3::int
          for update of r`,
        [typeId, start, limit],
      );
      // The filling fields in dependency order: a field after every `save` field it reads.
      const order = plans.order.filter((id) => cursors.has(id));
      const at = now();
      const base: EvalBase = {
        now: at,
        today: at.toISOString().slice(0, 10),
        timeZone: 'UTC',
        userId: null,
        currencyDigits,
      };
      const changes: ComputedChange[] = [];
      for (const raw of records) {
        const fields = order.filter((id) => {
          const cursor = cursors.get(id);
          return cursor === null || cursor === undefined || raw.id > cursor;
        });
        if (fields.length === 0) continue;
        const row = toRow(type, raw, { values: (v) => v });
        changes.push({ id: raw.id, values: evaluateSave(type, row, plans, fields, base, true) });
      }
      const changed = await writeComputed(tx, type, changes);
      const last = records.at(-1)?.id ?? start;
      // Asked even after a short page: a row deleted while the slice waited for its lock leaves
      // the page short without being the end.
      const [left] = await tx.query<{ more: boolean }>(
        `select exists (
           select 1 from ${table} r
            where r.type_id = $1::uuid and r.deleted_at is null
              and ($2::uuid is null or r.id > $2::uuid)) as more`,
        [typeId, last],
      );
      const atEnd = left?.more !== true;
      let total: string | null = null;
      if (rows.some((r) => r.total === null)) {
        const [counted] = await tx.query<{ n: string }>(
          `select count(*)::text as n from ${table} r
            where r.type_id = $1::uuid and r.deleted_at is null`,
          [typeId],
        );
        total = counted?.n ?? '0';
      }
      const ready: string[] = [];
      for (const r of rows) {
        const done = records.filter((x) => r.cursor === null || x.id > r.cursor).length;
        const lastId = records.at(-1)?.id;
        const cursor =
          lastId !== undefined && (r.cursor === null || lastId > r.cursor) ? lastId : r.cursor;
        await tx.query(
          `update tenant.computed_fields
              set cursor = $3::uuid, done = done + $4::bigint,
                  total = coalesce(total, $5::bigint),
                  state = case when $6::boolean then 'ready' else state end,
                  finished_at = case when $6::boolean then now() else finished_at end
            where tenant_id = $1::uuid and field_id = $2::uuid`,
          [tx.tenantId, r.field_id, cursor, done, total, atEnd],
        );
        if (atEnd) ready.push(r.field_id);
      }
      return {
        fieldIds: rows.map((r) => r.field_id),
        count: records.length,
        changed,
        ready,
        more: !atEnd,
      };
    },
    audit: (s) => ({ typeId, fieldIds: s.fieldIds, count: s.count }),
    events: (s) => {
      const events: OutboxEvent[] = [];
      if (s.changed.length > 0) {
        events.push({ topic: FORMULA_VALUES_CHANGED, payload: { typeId, ids: s.changed } });
      }
      if (s.ready.length > 0) {
        events.push({ topic: FORMULA_RECALCULATED, payload: { typeId, fieldIds: s.ready } });
      }
      if (events.length === 0) {
        events.push({
          topic: FORMULA_RECALC_PROGRESS,
          payload: { typeId, fieldIds: s.fieldIds, count: s.count },
        });
      }
      return events;
    },
  };
  try {
    const slice = await commitOf(ctx)(change);
    return { more: slice.more };
  } catch (error) {
    if (error instanceof NothingToDo) return nothing;
    throw error;
  }
}

/** What `reconcileComputed` changed: the fields set `filling` and the rows removed. */
export interface FormulaReconcilePlan {
  filling: { fieldId: string; typeId: string }[];
  removed: string[];
}

interface StateRow {
  field_id: string;
  type_id: string;
  formula_hash: string;
}

/** The `save` fields of `schema` with type and hash, and the `job` fields (left alone here). */
function storedFormulas(schema: SchemaView): {
  save: Map<string, { typeId: string; hash: string }>;
  job: Set<string>;
} {
  const plans = plansOf(schema);
  const save = new Map<string, { typeId: string; hash: string }>();
  const job = new Set<string>();
  for (const [typeId, tp] of plans.types) {
    for (const [fieldId, p] of tp.computed) {
      if (p.mode === 'job') job.add(fieldId);
      if (p.mode !== 'save') continue;
      const hash = formulaHash(plans, fieldId);
      if (hash !== undefined) save.set(fieldId, { typeId, hash });
    }
  }
  return { save, job };
}

function reconcileDiff(
  wanted: ReturnType<typeof storedFormulas>,
  rows: readonly StateRow[],
): FormulaReconcilePlan {
  const byField = new Map(rows.map((r) => [r.field_id, r]));
  const filling: FormulaReconcilePlan['filling'] = [];
  for (const [fieldId, w] of wanted.save) {
    const row = byField.get(fieldId);
    if (row === undefined || row.formula_hash !== w.hash || row.type_id !== w.typeId) {
      filling.push({ fieldId, typeId: w.typeId });
    }
  }
  const removed = rows
    .filter((r) => !wanted.save.has(r.field_id) && !wanted.job.has(r.field_id))
    .map((r) => r.field_id);
  return { filling, removed };
}

const STATE_ROWS = `select c.field_id::text as field_id, c.type_id::text as type_id, c.formula_hash
  from tenant.computed_fields c where c.tenant_id = $1::uuid order by c.field_id`;

/**
 * Brings the rows of `computed_fields` in line with the stored formulas of `ctx.schema` (design
 * 2.22, 4.7 `formula.reconcile`), a system write without a policy. A `save` field without a row,
 * or whose row has another hash, gets the row `filling` with `cursor` null, `done` 0, no `total`,
 * no `error`, `started_at` now; a row whose field is gone, has no formula or is computed on read
 * is deleted (the stored values stay). `job` fields are left alone. When nothing differs nothing
 * is written; otherwise one change (action `formula.reconcile`, event `formula.reconciled`).
 * Resolves to what changed; the caller queues `formula.recalc` for each type with a field
 * `filling`, through the events of the same change (`ctx.commit`).
 */
export async function reconcileComputed(ctx: SystemWriteContext): Promise<FormulaReconcilePlan> {
  const wanted = storedFormulas(ctx.schema);
  const empty: FormulaReconcilePlan = { filling: [], removed: [] };
  const seen = await ctx.db.read((tx) =>
    tx.query<StateRow & Record<string, unknown>>(STATE_ROWS, [tx.tenantId]),
  );
  const first = reconcileDiff(wanted, seen);
  if (first.filling.length === 0 && first.removed.length === 0) return empty;
  const change: Change<FormulaReconcilePlan> = {
    actor: systemActor(ctx, RECONCILE_REQUEST),
    action: 'formula.reconcile',
    object: { kind: 'config', id: ctx.db.tenantId },
    authorize: async () => {},
    validate: async () => {},
    apply: async (tx) => {
      const rows = await tx.query<StateRow & Record<string, unknown>>(`${STATE_ROWS} for update`, [
        tx.tenantId,
      ]);
      const plan = reconcileDiff(wanted, rows);
      if (plan.filling.length === 0 && plan.removed.length === 0) throw new NothingToDo();
      for (const { fieldId, typeId } of plan.filling) {
        await tx.query(
          `insert into tenant.computed_fields
             (tenant_id, field_id, type_id, formula_hash, state, cursor, done, total, error,
              started_at, finished_at)
           values ($1::uuid, $2::uuid, $3::uuid, $4, 'filling', null, 0, null, null, now(), null)
           on conflict (tenant_id, field_id) do update
             set type_id = excluded.type_id, formula_hash = excluded.formula_hash,
                 state = 'filling', cursor = null, done = 0, total = null, error = null,
                 started_at = now(), finished_at = null`,
          [tx.tenantId, fieldId, typeId, wanted.save.get(fieldId)?.hash],
        );
      }
      if (plan.removed.length > 0) {
        await tx.query(
          `delete from tenant.computed_fields
            where tenant_id = $1::uuid and field_id = any($2::uuid[])`,
          [tx.tenantId, plan.removed],
        );
      }
      return plan;
    },
    audit: (plan) => ({
      filling: plan.filling.map((f) => f.fieldId),
      removed: plan.removed,
    }),
    events: (plan) => [
      {
        topic: 'formula.reconciled',
        payload: { filling: plan.filling.map((f) => f.fieldId), removed: plan.removed },
      },
    ],
  };
  try {
    return await commitOf(ctx)(change);
  } catch (error) {
    if (error instanceof NothingToDo) return empty;
    throw error;
  }
}

/**
 * Ends the recalculation of type `typeId` that failed for good (design 4.7: after five failed
 * runs): every row of the type in state `filling` becomes `failed` with `error` = `code` (a short
 * code; anything else is kept as `recalc_failed`, so no text that could hold a value is stored)
 * and `finished_at` now, in one change (action `formula.failed`, event `formula.failed
 * { typeId, fieldIds, error }`). A type without such a row writes nothing. Resolves to the field
 * ids it set `failed`.
 */
export async function failComputed(
  ctx: SystemWriteContext,
  input: { typeId: string; code: string },
): Promise<string[]> {
  const { typeId } = input ?? ({} as { typeId: string });
  if (typeof typeId !== 'string' || !UUID.test(typeId)) return [];
  const error =
    typeof input.code === 'string' && ERROR_CODE.test(input.code)
      ? input.code
      : RECALC_ERROR_DEFAULT;
  const change: Change<string[]> = {
    actor: systemActor(ctx, RECALC_REQUEST),
    action: 'formula.failed',
    object: { kind: 'type', id: typeId },
    authorize: async () => {},
    validate: async () => {},
    apply: async (tx) => {
      const rows = await tx.query<{ field_id: string }>(
        `update tenant.computed_fields
            set state = 'failed', error = $3, finished_at = now()
          where tenant_id = $1::uuid and type_id = $2::uuid and state = 'filling'
          returning field_id::text as field_id`,
        [tx.tenantId, typeId, error],
      );
      if (rows.length === 0) throw new NothingToDo();
      return rows.map((r) => r.field_id).sort();
    },
    audit: (fieldIds) => ({ typeId, fieldIds, error }),
    events: (fieldIds) => [{ topic: 'formula.failed', payload: { typeId, fieldIds, error } }],
  };
  try {
    return await commitOf(ctx)(change);
  } catch (e) {
    if (e instanceof NothingToDo) return [];
    throw e;
  }
}

// ---------- Rules (design 2.24, 4.7; records.md §6.8, §6.9) ----------

/** The reads of the formula loader (`loadNeeds`, `evalOnRecords`): all it calls of a store. */
export type SystemReader = Pick<RecordStore, 'getMany' | 'list' | 'totals'>;

/** The savepoint each system read runs in; rolled back after it, so it leaves no trace. */
const READ_SAVEPOINT = 'erp_system_read';

/**
 * The reads the formula loader makes, as the system, inside a write: the store's own `getMany`,
 * `list` and `totals` called with `{ ...ctx, policy: systemPolicy(), db }`, where `db.read(fn)`
 * runs `fn(tx)` on the write's own transaction `tx`. No second connection is opened inside a
 * write (it could exhaust the pool under load), and the reads see the rows of this very write.
 * The reads run one at a time (the loader starts them together, and they share one connection
 * and the guard's savepoint name), each inside a savepoint that is rolled back after it, so the
 * settings a read makes for its transaction (`readSettings`, the parallel workers of `totals`)
 * do not outlive it and a refused read leaves the write's transaction usable. What it returns
 * is never handed to the caller of the write: only rules and `job` values read it.
 */
export function systemReader(ctx: StoreContext, tx: TenantReadTx): SystemReader {
  let queue: Promise<unknown> = Promise.resolve();
  const restore = async (): Promise<void> => {
    await tx.query(`rollback to savepoint ${READ_SAVEPOINT}`);
    await tx.query(`release savepoint ${READ_SAVEPOINT}`);
  };
  const inSavepoint = async <T>(fn: (t: TenantReadTx) => Promise<T>): Promise<T> => {
    await tx.query(`savepoint ${READ_SAVEPOINT}`);
    let result: T;
    try {
      result = await fn(tx);
    } catch (e) {
      // The read's own error wins (a transaction past its deadline refuses every statement).
      await restore().catch(() => undefined);
      throw e;
    }
    await restore();
    return result;
  };
  const db: TenantDb = {
    tenantId: tx.tenantId,
    read: <T>(fn: (t: TenantReadTx) => Promise<T>): Promise<T> => {
      const run = queue.then(() => inSavepoint(fn));
      queue = run.catch(() => undefined);
      return run;
    },
  };
  const sys: StoreContext = { ...ctx, policy: systemPolicy(), db };
  return {
    getMany: (typeId, ids) => getMany(sys, typeId, ids),
    list: (q) => list(sys, q),
    totals: (q) => totals(sys, q),
  };
}

/** A refusal of the store while a rule's inputs load: the rule cannot be evaluated. */
const isLoadRefusal = (e: unknown): boolean =>
  e instanceof ValidationError || e instanceof QueryLimitError;

/**
 * Checks the rules of `type` (`plansOf(...).rules`) on `row`, the row as it is written: every
 * stored value (hidden ones included) after `computeStored`, on `update` the merged row. What a
 * rule reads of other records (`via`, rollups) is loaded through `systemReader` on `tx`, so its
 * inputs are read without the saver's field rules (design 2.24). A result other than `true` gives
 * the issue `{ path: rule.fieldId ?? '', code: 'rule_failed', ruleId }`; an evaluation error, an
 * input that could not be read in full (`partial`), or a refusal of the store while its inputs
 * load, `code: 'rule_error'`: a rule never passes by
 * failing. All failed rules are thrown together as one `ValidationError`, whose issues carry no
 * value and no message (the client shows the configuration's message by `ruleId`).
 */
export async function checkRules(
  ctx: StoreContext,
  tx: TenantReadTx,
  type: RecordTypeDef,
  row: RecordRow,
): Promise<void> {
  const rules = typePlans(ctx.schema, type.id)?.rules ?? [];
  if (rules.length === 0) return;
  const reader = systemReader(ctx, tx);
  const now = ctx.now();
  const base = {
    now,
    today: now.toISOString().slice(0, 10),
    timeZone: 'UTC',
    userId: ctx.actor.userId,
    currencyDigits,
  };
  const issues: ValidationIssue[] = [];
  for (const rule of rules) {
    const path = rule.fieldId ?? '';
    let code: 'rule_failed' | 'rule_error' | undefined;
    try {
      // `loadNeeds` calls only the members of `SystemReader`.
      const [result] = await evalOnRecords(reader as RecordStore, type.id, [row], rule.plan, base, {
        schema: ctx.schema,
        policy: systemPolicy(),
      });
      // Under `systemPolicy()` nothing is hidden, so `partial` means an input could not be read
      // in full (a `MIN` or `MAX` rollup still open after its page limit): the rule was not
      // really evaluated, and an empty rollup must not let it pass.
      if (result === undefined || result.error !== undefined || result.partial) code = 'rule_error';
      else if (result.value !== true) code = 'rule_failed';
    } catch (e) {
      if (!isLoadRefusal(e)) throw e;
      code = 'rule_error';
    }
    if (code !== undefined) issues.push({ path, code, ruleId: rule.id });
  }
  if (issues.length > 0) throw new ValidationError(issues);
}

// ---------- Computed on read (design 2.18, 2.21, 4.7; records.md §1.9) ----------

/** The reads `readComputed` makes: the rows, and whatever the formulas need of other records. */
export type ComputedReader = Pick<RecordStore, 'getMany' | 'list' | 'totals'>;

/**
 * The `read` fields among `fieldIds` with every `read` field of the same type that they read,
 * directly or through another one, in dependency order (a field after each it reads). Only
 * fields of `candidates` are taken: the visible `read` fields of the type. A dependency that is
 * hidden is never among them, and `effectivePolicy` hides every field that reads one.
 */
function readOrder(
  schema: SchemaView,
  candidates: ReadonlySet<string>,
  fieldIds: readonly string[],
): string[] {
  const fields = plansOf(schema).fields;
  const out: string[] = [];
  const done = new Set<string>();
  const visit = (id: string, depth: number): void => {
    // Plans hold no cycle; the depth bound only guards against a malformed plan.
    if (done.has(id) || !candidates.has(id) || depth > candidates.size) return;
    for (const dep of fields.get(id)?.reads ?? []) visit(dep, depth + 1);
    if (done.has(id)) return;
    done.add(id);
    out.push(id);
  };
  for (const id of fieldIds) visit(id, 0);
  return out;
}

/**
 * `RecordStore.computed` (records.md §1.9; design 2.21, 4.7). For at most `GET_MANY_IDS_MAX`
 * ids (more is the `ValidationError` of `getMany`, also for a type the caller may not read):
 * reads the rows through `reader.getMany`, the caller's own store, so an id the caller may not
 * read (of another tenant, deleted, outside a read condition) is absent from the answer as if
 * it did not exist. Then evaluates the type's `read` plans (all, or those among `fieldIds`; any
 * other id is ignored) with `evalOnRecords` over `reader` and the store's policy, one field at a
 * time for all rows together, so the store calls do not grow with the number of ids; `partial`
 * comes from the loader, from a `read` field read in turn, and is set for a formula that reads a
 * `read` field of another record (stored nowhere, so the loader has no value for it). A `job` field that is not ready
 * answers its stored value (as the caller may see it) with `stale: true`. A field `ctx.policy`
 * hides (`effectivePolicy` hides every computed field over a hidden input) is never computed nor
 * answered. The volatile values come from the store's clock, the UTC day and the actor.
 */
export async function readComputed(
  ctx: StoreContext,
  reader: ComputedReader,
  typeId: string,
  ids: string[],
  fieldIds?: string[],
): Promise<Record<string, Record<string, ComputedValue>>> {
  const type = typeOf(ctx, typeId);
  if (!Array.isArray(ids) || ids.length > GET_MANY_IDS_MAX) {
    throw new ValidationError([{ path: 'ids', code: 'out_of_range' }]);
  }
  const access = readAccessOrNull(ctx, type);
  if (access === null) return {};
  const visible = new Set(access.visible.fields.map((f) => f.id));
  const asked =
    fieldIds === undefined || !Array.isArray(fieldIds)
      ? null
      : new Set(fieldIds.filter((id): id is string => typeof id === 'string'));

  const plans = typePlans(ctx.schema, type.id);
  const readable = new Set<string>();
  const wantedRead: string[] = [];
  const jobFields: string[] = [];
  for (const [id, p] of plans?.computed ?? []) {
    if (!visible.has(id)) continue;
    if (p.mode === 'read') readable.add(id);
    if (asked !== null && !asked.has(id)) continue;
    if (p.mode === 'read') wantedRead.push(id);
    else if (p.mode === 'job') jobFields.push(id);
  }
  const pending = uncached(ctx, jobFields);
  const notReady =
    pending.length === 0
      ? new Set<string>()
      : await ctx.db.read((tx) => notReadyAmong(ctx, tx, pending));
  const stale = jobFields.filter((id) => notReady.has(id));

  const rows = await reader.getMany(type.id, ids);
  const out: Record<string, Record<string, ComputedValue>> = {};
  for (const row of rows) out[row.id] = {};
  if (rows.length === 0 || plans === undefined) return out;

  const order = readOrder(ctx.schema, readable, wantedRead);
  const answered = new Set(wantedRead);
  const fields = new Map<string, FieldDef>(type.fields.map((f) => [f.id, f]));
  const reads = plansOf(ctx.schema).fields;
  const now = ctx.now();
  const base = {
    now,
    today: now.toISOString().slice(0, 10),
    timeZone: 'UTC',
    userId: ctx.actor.userId,
    currencyDigits,
  };
  // The rows as later `read` fields read them: each computed value is put in before the next.
  const whole: RecordRow[] = rows.map((r) => ({ ...r, values: { ...r.values } }));
  const partialOf = new Map<string, boolean[]>();
  // A `read` field of another record is stored nowhere, so the loader finds no value for it: a
  // formula that reads one through a relation cannot be complete and is marked `partial`.
  const isReadField = (id: string): boolean => {
    const typeOfField = reads.get(id)?.typeId;
    if (typeOfField === undefined) return false;
    return typePlans(ctx.schema, typeOfField)?.computed.get(id)?.mode === 'read';
  };
  const readsOtherReadField = (plan: { needs: readonly Need[] }): boolean =>
    plan.needs.some((need) =>
      need.k === 'via'
        ? need.fields.some(isReadField)
        : isReadField(need.fieldId) || (need.measure !== undefined && isReadField(need.measure)),
    );
  for (const fieldId of order) {
    const field = fields.get(fieldId);
    const plan = plans.computed.get(fieldId);
    if (field === undefined || plan === undefined) continue;
    // `loadNeeds` calls only the members of `ComputedReader`.
    const results = await evalOnRecords(reader as RecordStore, type.id, whole, plan.plan, base, {
      schema: ctx.schema,
      policy: ctx.policy,
    });
    const inherited = (reads.get(fieldId)?.reads ?? [])
      .map((dep) => partialOf.get(dep))
      .filter((p): p is boolean[] => p !== undefined);
    const missing = readsOtherReadField(plan.plan);
    const partials: boolean[] = [];
    results.forEach((r, i) => {
      const row = whole[i] as RecordRow;
      const partial = r.partial || missing || inherited.some((p) => p[i] === true);
      partials.push(partial);
      const value = r.error === undefined ? fromFValue(field, r.value) : undefined;
      if (value === undefined) delete row.values[fieldId];
      else row.values[fieldId] = value;
      if (!answered.has(fieldId)) return;
      const entry: ComputedValue = { value: value ?? null, partial };
      if (r.error !== undefined) entry.error = r.error;
      (out[row.id] as Record<string, ComputedValue>)[fieldId] = entry;
    });
    partialOf.set(fieldId, partials);
  }
  for (const row of rows) {
    const answer = out[row.id] as Record<string, ComputedValue>;
    for (const fieldId of stale) {
      const stored = Object.hasOwn(row.values, fieldId) ? row.values[fieldId] : undefined;
      answer[fieldId] = { value: stored ?? null, partial: false, stale: true };
    }
  }
  return out;
}

// ---------- Values from other records (design 2.21, 2.25, 3.3, 4.7, 10.3; records.md §1.9) ----------

/** The event of a recompute that changed no value but the links of a rollup: `{ typeId, count }`. */
export const FORMULA_RECOMPUTED = 'formula.recomputed';
const RECOMPUTE_ACTION = 'formula.recomputed';

/**
 * The records one `computeJobValues` computes at most: those asked for and the records that still
 * count a source moved from them to one of those (docs/DECISIONS.md, T07DS10a review).
 */
const JOB_TARGETS_MAX = 1000;

/** What `computeJobValues` did. */
export interface JobValuesResult {
  /** The ids of the records whose stored values changed, in the order of `ids`. */
  changed: string[];
  /** The rows of `tenant.formula_links` inserted, repointed or deleted. */
  links: number;
}

type RollupNeed = Extract<Need, { k: 'rollup' }>;

const rollupNeeds = (plan: { needs: readonly Need[] }): RollupNeed[] =>
  plan.needs.filter((n): n is RollupNeed => n.k === 'rollup');

const isWhere = (v: unknown): v is Expr =>
  typeof v === 'object' && v !== null && (v as Expr).v === 1 && 'root' in v;

/** The records a rollup counts for the targets `ids`: the reference in `ids`, and its `where`. */
function countedFilter(need: RollupNeed, ids: readonly string[]): Expr {
  const args: ExprNode[] = [
    { op: 'in', left: { field: need.fieldId }, right: ids.map((id) => ({ value: id })) },
  ];
  if (isWhere(need.where)) args.push(need.where.root);
  return { v: 1, root: { op: 'and', args } };
}

/**
 * Per source record, the target among `ids` it is counted for by the rollups `needs` of one
 * field, read through `reader` (the system's reads on the write's transaction), every page. A
 * source counted for two targets of the same field (two rollups over two references of one type)
 * keeps the first, in the order of the rollups (the primary key holds one target per source).
 * Null when the store refuses the read (`ValidationError`, `QueryLimitError`).
 */
async function countedSources(
  reader: SystemReader,
  needs: readonly RollupNeed[],
  ids: readonly string[],
): Promise<Map<string, string> | null> {
  try {
    return await readCounted(reader, needs, ids);
  } catch (e) {
    // A condition on a field being recalculated, or a read past the guard's limits: what was
    // counted is unknown, so the links stay as they are (the value is empty, design 2.26).
    if (isLoadRefusal(e)) return null;
    throw e;
  }
}

async function readCounted(
  reader: SystemReader,
  needs: readonly RollupNeed[],
  ids: readonly string[],
): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const targets = new Set(ids);
  for (const need of needs) {
    for (let i = 0; i < ids.length; i += GET_MANY_IDS_MAX) {
      const filter = countedFilter(need, ids.slice(i, i + GET_MANY_IDS_MAX));
      let cursor: string | undefined;
      do {
        const page = await reader.list({
          typeId: need.typeId,
          filter,
          limit: LIST_LIMIT_MAX,
          ...(cursor === undefined ? {} : { cursor }),
        });
        for (const row of page.rows) {
          const target = row.values[need.fieldId];
          if (typeof target !== 'string' || !targets.has(target)) continue;
          if (!out.has(row.id)) out.set(row.id, target);
        }
        cursor = page.nextCursor ?? undefined;
      } while (cursor !== undefined);
    }
  }
  return out;
}

/**
 * Brings the rows of `tenant.formula_links` of the `job` field `fieldId` for the targets `ids` in
 * line with `counted` (source id to target id): one row `(field, source, target)` per source
 * counted, a row of a source counted elsewhere repointed, the rows of targets in `ids` whose
 * source is no longer counted deleted. A row is repointed only away from a target among `ids`
 * (computed in this change): a record outside them still counts the source in its stored value,
 * so its row stays for the change that recomputes it to find. Resolves to the number of rows
 * inserted, repointed or deleted.
 */
async function syncLinks(
  tx: TenantWriteTx,
  fieldId: string,
  ids: readonly string[],
  counted: ReadonlyMap<string, string>,
): Promise<number> {
  const sources = [...counted.keys()].sort();
  const targets = sources.map((s) => counted.get(s) as string);
  const [gone] = await tx.query<{ n: number }>(
    `with d as (
       delete from tenant.formula_links l
        where l.tenant_id = $1::uuid and l.field_id = $2::uuid
          and l.target_record_id = any($3::uuid[])
          and not (l.source_record_id = any($4::uuid[]))
        returning 1)
     select count(*)::int as n from d`,
    [tx.tenantId, fieldId, [...new Set(ids)], sources],
  );
  let n = gone?.n ?? 0;
  if (sources.length > 0) {
    const [put] = await tx.query<{ n: number }>(
      `with u as (
         insert into tenant.formula_links as l
           (tenant_id, field_id, source_record_id, target_record_id)
         select $1::uuid, $2::uuid, s.source, s.target
           from unnest($3::uuid[], $4::uuid[]) as s(source, target)
         on conflict (tenant_id, field_id, source_record_id) do update
           set target_record_id = excluded.target_record_id
           where l.target_record_id <> excluded.target_record_id
             and l.target_record_id = any($5::uuid[])
         returning 1)
       select count(*)::int as n from u`,
      [tx.tenantId, fieldId, sources, targets, [...new Set(ids)]],
    );
    n += put?.n ?? 0;
  }
  return n;
}

/**
 * Computes and stores the `job` fields of `type` (values from other records, design 2.21) for the
 * live records among `ids`, inside the caller's write transaction `tx` (records.md §1.9; design
 * 2.25, 4.7, 10.3). All of the type's `job` fields, or those among `fieldIds`.
 *
 * The records are locked `for update` first, then read with their needs through `systemReader`
 * on `tx`: a `job` value is computed as the system, so a source record the caller may not read
 * still counts and nothing is hidden (no second connection). The fields are evaluated in
 * dependency order: each `job` field with `evalOnRecords`; then, for each record, every `save`
 * field that reads a `job` field whose value changed (directly or through another such `save`
 * field) is computed again, in `order`, from the row with the new values, as `computeStored`
 * does for a system write (`currency_mix` gives no value). An evaluation error, or an input that
 * could not be read in full, gives no value (design 2.26). Everything is written by
 * `writeComputed`: no version, history row or `record.*` event; the change that holds this call
 * emits `formula.values.changed { typeId, ids: changed }` when `changed` is not empty.
 *
 * For each computed `job` field with a rollup, `tenant.formula_links` holds afterwards one row
 * `(field, source, target)` per source record counted for a record of `ids`, and no row of a
 * target of `ids` whose source is no longer counted (design 3.3). A source counted now whose row
 * names another record (a line moved in from invoice C that C has not been recomputed for) means
 * that C still counts it: C is computed in the same change too (as the system, also when the
 * caller of `recompute` may not read it), and so on for the records C takes lines from, up to
 * `JOB_TARGETS_MAX` records in all; past that, such a row keeps naming its old record, for the
 * change that recomputes that one (docs/DECISIONS.md, T07DS10a review).
 */
export async function computeJobValues(
  ctx: StoreContext,
  tx: TenantWriteTx,
  type: RecordTypeDef,
  ids: readonly string[],
  fieldIds?: readonly string[],
): Promise<JobValuesResult> {
  const none: JobValuesResult = { changed: [], links: 0 };
  const plans = typePlans(ctx.schema, type.id);
  if (plans === undefined || !Array.isArray(ids)) return none;
  const asked =
    fieldIds === undefined ? null : new Set(fieldIds.filter((id) => typeof id === 'string'));
  const jobs = new Set<string>();
  for (const [id, p] of plans.computed) {
    if (p.mode === 'job' && (asked === null || asked.has(id))) jobs.add(id);
  }
  const wanted = [...new Set(ids.filter((id) => typeof id === 'string' && UUID.test(id)))];
  if (jobs.size === 0 || wanted.length === 0) return none;

  // Locked before they are read, so no save changes an input between the read and the write.
  const lock = async (some: readonly string[]): Promise<Set<string>> => {
    const locked = await tx.query<{ id: string }>(
      `select r.id::text as id from ${tableOf(type)} r
        where r.type_id = $1::uuid and r.id = any($2::uuid[]) and r.deleted_at is null
        order by r.id
        for update of r`,
      [type.id, some],
    );
    return new Set(locked.map((r) => r.id));
  };
  const live = await lock(wanted);
  const reader = systemReader(ctx, tx);
  const order = wanted.filter((id) => live.has(id));

  // What each rollup `job` field counts, and the records that still count a source moved away
  // from them: those are computed too (see above). `null`: the store refused the read, so that
  // field's links stay as they are.
  const linked = new Map<string, RollupNeed[]>();
  for (const fieldId of jobs) {
    const plan = plans.computed.get(fieldId);
    const needs = plan === undefined ? [] : rollupNeeds(plan.plan);
    if (needs.length > 0) linked.set(fieldId, needs);
  }
  const counted = new Map<string, Map<string, string> | null>();
  const targets = [...wanted];
  const seen = new Set(wanted);
  let fresh = order;
  while (fresh.length > 0 && linked.size > 0) {
    const moved = new Set<string>();
    for (const [fieldId, needs] of linked) {
      const sofar = counted.get(fieldId);
      if (sofar === null) continue;
      const part = await countedSources(reader, needs, fresh);
      if (part === null) {
        counted.set(fieldId, null);
        continue;
      }
      const all = sofar ?? new Map<string, string>();
      for (const [source, target] of part) if (!all.has(source)) all.set(source, target);
      counted.set(fieldId, all);
      if (part.size === 0) continue;
      const elsewhere = await tx.query<{ id: string }>(
        `select distinct l.target_record_id::text as id from tenant.formula_links l
          where l.tenant_id = $1::uuid and l.field_id = $2::uuid
            and l.source_record_id = any($3::uuid[])
            and not (l.target_record_id = any($4::uuid[]))`,
        [tx.tenantId, fieldId, [...part.keys()], targets],
      );
      for (const r of elsewhere) if (!seen.has(r.id)) moved.add(r.id);
    }
    if (moved.size === 0 || targets.length + moved.size > JOB_TARGETS_MAX) break;
    const more = [...moved].sort();
    for (const id of more) {
      seen.add(id);
      targets.push(id);
    }
    const alive = await lock(more);
    fresh = more.filter((id) => alive.has(id));
    order.push(...fresh);
  }

  const rows: RecordRow[] = [];
  for (let i = 0; i < order.length; i += GET_MANY_IDS_MAX) {
    rows.push(...(await reader.getMany(type.id, order.slice(i, i + GET_MANY_IDS_MAX))));
  }

  const now = ctx.now();
  const base: EvalBase = {
    now,
    today: now.toISOString().slice(0, 10),
    timeZone: 'UTC',
    userId: null,
    currencyDigits,
  };
  const fields = new Map<string, FieldDef>(type.fields.map((f) => [f.id, f]));
  const reads = plansOf(ctx.schema).fields;
  // The `job` fields asked for and every `save` field, a field after each of them it reads.
  const own = new Set([...jobs, ...plans.order]);
  const sequence = readOrder(ctx.schema, own, [...jobs, ...plans.order]);
  const whole: RecordRow[] = rows.map((r) => ({ ...r, values: { ...r.values } }));
  const out: Record<string, FieldValue | null>[] = rows.map(() => ({}));
  /** Per row, the fields whose value differs from the one read. */
  const dirty: Set<string>[] = rows.map(() => new Set());

  /** Puts the new value of `fieldId` into row `i`, so later fields read it, and notes a change. */
  const put = (i: number, fieldId: string, value: FieldValue | null): void => {
    const row = whole[i] as RecordRow;
    const before = Object.hasOwn(row.values, fieldId) ? row.values[fieldId] : undefined;
    if (!sameValue(before ?? null, value)) (dirty[i] as Set<string>).add(fieldId);
    (out[i] as Record<string, FieldValue | null>)[fieldId] = value;
    if (value === null) delete row.values[fieldId];
    else row.values[fieldId] = value;
  };

  if (whole.length > 0) {
    for (const fieldId of sequence) {
      const field = fields.get(fieldId);
      const plan = plans.computed.get(fieldId);
      if (field === undefined || plan === undefined) continue;
      if (plan.mode === 'job') {
        if (!jobs.has(fieldId)) continue;
        // `loadNeeds` calls only the members of `SystemReader`.
        const results = await evalOnRecords(
          reader as RecordStore,
          type.id,
          whole,
          plan.plan,
          base,
          {
            schema: ctx.schema,
            policy: systemPolicy(),
          },
        );
        results.forEach((r, i) => {
          const value =
            r.error === undefined && !r.partial ? fromFValue(field, r.value) : undefined;
          put(i, fieldId, value ?? null);
        });
        continue;
      }
      // A `save` field: again only where something it reads changed here.
      const deps = reads.get(fieldId)?.reads ?? [];
      whole.forEach((row, i) => {
        const changed = dirty[i] as Set<string>;
        if (!deps.some((d) => changed.has(d))) return;
        const value = evaluateSave(type, row, plans, [fieldId], base, true)[fieldId] ?? null;
        put(i, fieldId, value);
      });
    }
  }

  const changes: ComputedChange[] = whole.map((row, i) => ({
    id: row.id,
    values: out[i] as Record<string, FieldValue | null>,
  }));
  const changed = await writeComputed(tx, type, changes);

  let links = 0;
  for (const [fieldId, map] of counted) {
    if (map !== null) links += await syncLinks(tx, fieldId, targets, map);
  }
  return { changed, links };
}

/**
 * `RecordStore.recompute` (records.md §1.9; design 4.7, 10.3). At most `GET_MANY_IDS_MAX` ids
 * (more is `ValidationError` `{ path: 'ids', code: 'out_of_range' }`, also for a type the caller
 * may not read). Only the ids `getMany` of the caller's own store returns are recomputed; the
 * others are skipped without a sign, so the call tells nothing about them (a record that still
 * counts a line moved to one of them is recomputed with them, as the system: see
 * `computeJobValues`). Their `job` fields are
 * recomputed by `computeJobValues` in one `commitChange` (action `formula.recomputed`, object the
 * type, audit `{ typeId, count, changed }` without a value), whose event is
 * `formula.values.changed { typeId, ids }` when a value changed, otherwise
 * `formula.recomputed { typeId, count }` when only rollup links changed. A change that changes
 * nothing is rolled back: no audit row, no event.
 */
export async function recomputeJobs(
  ctx: StoreContext,
  typeId: string,
  ids: string[],
): Promise<void> {
  const type = typeOf(ctx, typeId);
  if (!Array.isArray(ids) || ids.length > GET_MANY_IDS_MAX) {
    throw new ValidationError([{ path: 'ids', code: 'out_of_range' }]);
  }
  const plans = typePlans(ctx.schema, type.id);
  if (plans === undefined || ![...plans.computed.values()].some((p) => p.mode === 'job')) return;
  const readable = (await getMany(ctx, type.id, ids)).map((r) => r.id);
  if (readable.length === 0) return;
  const change: Change<JobValuesResult> = {
    actor: ctx.actor,
    action: RECOMPUTE_ACTION,
    object: { kind: 'type', id: type.id },
    // Who may ask was settled by `getMany`: only the records the caller may read are computed.
    authorize: async () => {},
    validate: async () => {},
    apply: async (tx) => {
      const result = await computeJobValues(ctx, tx, type, readable);
      if (result.changed.length === 0 && result.links === 0) throw new NothingToDo();
      return result;
    },
    audit: (r) => ({ typeId: type.id, count: readable.length, changed: r.changed.length }),
    events: (r) =>
      r.changed.length > 0
        ? [{ topic: FORMULA_VALUES_CHANGED, payload: { typeId: type.id, ids: r.changed } }]
        : [{ topic: FORMULA_RECOMPUTED, payload: { typeId: type.id, count: readable.length } }],
  };
  try {
    await commitChange(ctx.db, change);
  } catch (e) {
    if (e instanceof NothingToDo) return;
    throw e;
  }
}
