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
// `recomputeJobs` is `RecordStore.recompute`. Rules, `job` values and `systemReads`
// (`system-read.ts`) are the only uses of `systemPolicy()` here.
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
  type AccessPolicy,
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
import {
  formulaHash,
  plansOf,
  schemaHasFormulas,
  type TypeFormulaPlans,
} from '../formula/plans.ts';
import { rowContext } from '../formula/row.ts';
import { currencyDigits, fromFValue } from '../formula/values.ts';
import { typedTableOf } from '../model/typed-tables.ts';
import { systemPolicy } from '../system.mts';
import { canBeFixed, lockDrafts, lockWithParents } from './document-locks.ts';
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
import { maintainIndexMany } from './index-entries.ts';
import type { SystemWriteContext } from './links.ts';
import { list } from './list.ts';
import { sameValue } from './merge.ts';
import { syncSearchIndexMany } from './search.ts';
import { clearedToDefaults } from './system-fields.ts';
import { totals } from './totals.ts';

/** Where a query names a field that is not ready (records.md §2.4). */
export type NotReadyPath = 'filter' | 'sort' | 'groupBy' | 'thenBy' | 'measures';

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

/** The plans of one type; undefined, without asking `plansOf`, on a schema without formulas. */
const typePlans = (schema: SchemaView, typeId: string): TypeFormulaPlans | undefined =>
  schemaHasFormulas(schema) ? plansOf(schema).types.get(typeId) : undefined;

/** The stored computed fields (`save` and `job`) of a type, in the order of its plans. */
function storedFieldsOf(schema: SchemaView, type: RecordTypeDef): string[] {
  const plans = typePlans(schema, type.id);
  if (plans === undefined) return [];
  const out: string[] = [];
  for (const [id, p] of plans.computed) if (p.mode !== 'read') out.push(id);
  return out;
}

/**
 * The fields of a type computed on read: unknown to filters, sorting, grouping and totals (also
 * `filterIssue`, the working-set filter check of offline use).
 */
export function readFieldsOf(schema: SchemaView, type: RecordTypeDef): Set<string> {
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

/**
 * Whether the store reads through a reporting handle (`getTenantDb(..., { copy: 'reporting' })`).
 * Its answers may come from a copy that is behind the database, so such a store neither uses nor
 * fills what this process keeps about the database itself (`readyCache`, the totals memory).
 */
export const readsCopy = (ctx: Pick<StoreContext, 'db'>): boolean => ctx.db.copy !== undefined;

/**
 * The fields among `fieldIds` (stored computed fields) whose positive answer is not cached; all of
 * them for a store on a reporting handle (`readsCopy`).
 */
function uncached(ctx: StoreContext, fieldIds: readonly string[]): Pending[] {
  if (fieldIds.length === 0) return [];
  const plans = plansOf(ctx.schema);
  const known = readsCopy(ctx) ? undefined : readyCache.get(ctx.schema);
  const out: Pending[] = [];
  for (const fieldId of fieldIds) {
    const hash = formulaHash(plans, fieldId);
    if (hash === undefined) continue;
    const key = `${ctx.db.tenantId}|${fieldId}|${hash}`;
    if (known?.has(key) !== true) out.push({ fieldId, hash, key });
  }
  return out;
}

/**
 * Reads the rows of `pending` once; caches the ready ones (never what a reporting handle read) and
 * answers the others.
 */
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
      if (readsCopy(ctx)) continue;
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
 * are all cached as ready, costs no query. For a store on a reporting handle `notReady` is empty
 * here: two of its reads may run on the copy and on the database itself, so the states are read in
 * the very transaction that uses the fields (`accessIn`).
 */
export async function readinessOf(ctx: StoreContext, type: RecordTypeDef): Promise<Readiness> {
  const read = readFieldsOf(ctx.schema, type);
  if (readsCopy(ctx)) return { read, notReady: new Set() };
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

/**
 * The access a query's statements are built with inside their transaction `tx`: `access` as it is,
 * except for a store on a reporting handle, whose fields' states are read here, where the rows are
 * read (`readinessOf`).
 */
export async function accessIn(
  ctx: StoreContext,
  tx: TenantTx,
  type: RecordTypeDef,
  access: ReadAccess,
): Promise<ReadAccess> {
  if (!readsCopy(ctx)) return access;
  const notReady = await notReadyOf(ctx, tx, storedFieldsOf(ctx.schema, type));
  return withReadiness(access, { read: new Set(), notReady });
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

/**
 * What `computeStored` needs of its caller: the schema, the clock and the writing user, and for a
 * user's save the saver's policy (the store's, made effective by `effectivePolicy`).
 */
export interface ComputeContext {
  schema: SchemaView;
  now: () => Date;
  actor: { userId: string | null };
  /** The saver's effective policy: the fields it hides never refuse a save (`computeStored`). */
  policy?: AccessPolicy;
}

/**
 * The fields of `type` that `policy` hides (`hidden` of the type's policy, or of `all`); none
 * without a policy. Under an effective policy this includes every computed field that reads a
 * hidden field (permissions.md §3.10).
 */
function hiddenFieldsOf(policy: AccessPolicy | undefined, type: RecordTypeDef): Set<string> {
  const hidden = (policy?.types[type.id] ?? policy?.all)?.hidden;
  return new Set(Array.isArray(hidden) ? hidden.filter((id) => typeof id === 'string') : []);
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
 *
 * A `save` field that `ctx.policy` hides from the saver never refuses either: its `currency_mix`
 * gives `null` as for a system write. A refusal would name a field the saver may not see, and
 * whether it happens depends on the hidden inputs (trying currencies would reveal the currency of
 * a hidden money field); so the saver's answer is the same whatever the hidden values are. Every
 * field that reads a hidden field is hidden too (`effectivePolicy`), so no visible field reads the
 * `null` (docs/DECISIONS.md, T07D review repair).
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
  const quiet = opts.system === true ? true : hiddenFieldsOf(ctx.policy, type);
  return evaluateSave(type, row, plans, plans.order, base, quiet);
}

/** The context of an evaluation: the clock, the user and the digits of each currency. */
type EvalBase = Parameters<typeof rowContext>[2];

/**
 * The evaluation of `computeStored`, for the `save` fields among `fieldIds` (in the order given,
 * which is `order` or a part of it): each reads the values computed before it; the other values
 * are those of `row`. `quiet`: `true` (a system write) or the set of fields hidden from the saver;
 * for those `currency_mix` gives `null` instead of a refusal.
 */
function evaluateSave(
  type: RecordTypeDef,
  row: RecordRow,
  plans: TypeFormulaPlans,
  fieldIds: readonly string[],
  base: EvalBase,
  quiet: true | ReadonlySet<string>,
): Record<string, FieldValue | null> {
  const out: Record<string, FieldValue | null> = {};
  const fields = new Map<string, FieldDef>(type.fields.map((f) => [f.id, f]));
  const whole: RecordRow = { ...row, values: { ...row.values } };
  for (const fieldId of fieldIds) {
    const field = fields.get(fieldId);
    const plan = plans.computed.get(fieldId);
    if (field === undefined || plan === undefined || plan.mode !== 'save') continue;
    const result = evaluatePlan(plan.plan, rowContext(type, whole, base));
    if (result.error === 'currency_mix' && quiet !== true && !quiet.has(fieldId)) {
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

/**
 * `changedComputed` as a write of a row of `type` stores it: an empty result for a column that
 * takes no null is the default of the column (records.md §6.9).
 */
export async function computedPatch(
  tx: TenantWriteTx,
  type: RecordTypeDef,
  stored: Values,
  computed: Record<string, FieldValue | null>,
): Promise<Record<string, FieldValue | null>> {
  const changed = changedComputed(stored, computed);
  return changedComputed(stored, await clearedToDefaults(tx, type, changed));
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
 * `formula.values.changed { typeId, ids }` with them when there are any. A record of a document table
 * that is not a draft, and a line of one, is left as it is and not in the answer; the documents of
 * lines are locked before the lines (`lockDrafts`).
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
  const wantedIds = [...new Set(wanted.map((c) => c.id))];
  const rows: StoredRow[] = canBeFixed(type)
    ? await lockDrafts(tx, type, wantedIds)
    : await tx.query<StoredRow & Record<string, unknown>>(
        `select ${rowColumns(type)} from ${tableOf(type)} r
      where r.type_id = $1::uuid and r.id = any($2::uuid[]) and r.deleted_at is null
      order by r.id
      for update of r`,
        [type.id, wantedIds],
      );
  const stored = new Map<string, Values>(rows.map((r) => [r.id, r.vals ?? {}]));
  // An empty result for a column that takes no null is its default (`computedPatch`), asked once
  // for all the changes.
  const empty: ComputedChange['values'] = {};
  for (const { values } of wanted) {
    for (const [fieldId, value] of Object.entries(values))
      if (value === null) empty[fieldId] = null;
  }
  const defaults = await clearedToDefaults(tx, type, empty);
  const storedForm = (values: ComputedChange['values']) =>
    Object.fromEntries(Object.entries(values).map(([f, v]) => [f, v ?? defaults[f] ?? null]));
  const copying = type.storage === 'json' && currentTenantStorage().records === 'copying';
  // The changes in rounds that name each record once: a record named by several changes gets
  // them one after another, each over the values the one before it left. Each round is one
  // statement per shape of its patches (normally one), not one per record (step T07DS14a).
  const changedAt = new Set<number>();
  const touched = new Set<string>();
  let pending = wanted.map((change, at) => ({ change, at }));
  while (pending.length > 0) {
    const seen = new Set<string>();
    const round: typeof pending = [];
    const later: typeof pending = [];
    for (const p of pending) {
      if (seen.has(p.change.id)) later.push(p);
      else {
        seen.add(p.change.id);
        round.push(p);
      }
    }
    pending = later;
    const patches: { id: string; at: number; patch: Record<string, FieldValue | null> }[] = [];
    for (const { change, at } of round) {
      const before = stored.get(change.id);
      if (before === undefined) continue;
      const patch = changedComputed(before, storedForm(change.values));
      if (Object.keys(patch).length > 0) patches.push({ id: change.id, at, patch });
    }
    if (patches.length === 0) continue;
    const written = await updateComputed(tx, type, patches);
    for (const p of patches) {
      const vals = written.get(p.id);
      if (vals === undefined) continue;
      stored.set(p.id, vals);
      changedAt.add(p.at);
      touched.add(p.id);
    }
  }
  if (touched.size === 0) return [];
  const ids = [...touched];
  if (copying) {
    // While the online step 0250_records_split copies the tenant, the engine copies an old row
    // over its split row only when its version is higher; this write keeps the version, so a
    // split row the engine copied already gets the new `data` here (same version only, the
    // form the engine writes), or the tenant would read the older value once it is `split`.
    // Both rows are locked: the old one above, the split one by this update.
    await tx.query(
      `update tenant.records_v2 as v set data = r.data
         from tenant.records r
        where r.tenant_id = $1::uuid and r.id = any($2::uuid[])
          and v.tenant_id = r.tenant_id and v.id = r.id and v.version = r.version`,
      [tx.tenantId, ids],
    );
  }
  await syncSearchIndexMany(
    tx,
    type,
    ids.map((id) => ({ id, values: stored.get(id) ?? {} })),
  );
  await maintainIndexMany(tx, type, ids);
  const changed: string[] = [];
  wanted.forEach((change, at) => {
    if (changedAt.has(at) && !changed.includes(change.id)) changed.push(change.id);
  });
  return changed;
}

/**
 * Writes the computed patches of `patches` (distinct live records of `type`, read `for update` by
 * the caller) as `writeComputed` describes: one `update` per shape of patch (the column-backed
 * fields it sets), every record of the shape in it; the values travel as one JSON array, never as
 * SQL. Resolves to the stored values of each row written, by id.
 */
async function updateComputed(
  tx: TenantWriteTx,
  type: RecordTypeDef,
  patches: readonly { id: string; patch: Record<string, FieldValue | null> }[],
): Promise<Map<string, Values>> {
  const data = type.storage === 'json' ? 'data' : 'extra';
  const fields = new Map(type.fields.map((f) => [f.id, f]));
  const columnOf = (fieldId: string): FieldDef | undefined => {
    const field = fields.get(fieldId);
    if (!field) throw new Error(`type ${type.key} has no field ${fieldId}`);
    return type.storage === 'table' && field.column !== undefined ? field : undefined;
  };
  // Patches by the column-backed fields they set, in a fixed order.
  const shapes = new Map<string, { columns: FieldDef[]; rows: typeof patches }>();
  for (const p of patches) {
    const columns = Object.keys(p.patch)
      .map(columnOf)
      .filter((f): f is FieldDef => f !== undefined)
      .sort((x, y) => (x.id < y.id ? -1 : 1));
    const key = columns.map((f) => f.id).join(',');
    const shape = shapes.get(key) ?? { columns, rows: [] };
    (shape.rows as { id: string; patch: Record<string, FieldValue | null> }[]).push(p);
    shapes.set(key, shape);
  }
  const out = new Map<string, Values>();
  for (const { columns, rows } of shapes.values()) {
    // Per column-backed field its `SET` items over the element `e.x` of the JSON array, which is
    // `{ id, json, v: [...] }`: `v` holds the column values in the order of `sets`.
    const sets: string[] = [];
    const casts: string[] = [];
    for (const field of columns) {
      const column = field.column as string;
      if (!SET_IDENT.test(column)) throw new Error(`field ${field.key} names no valid column`);
      if (field.type === 'money') {
        casts.push('bigint', 'text');
        sets.push(`${column} = (e.x -> 'v' ->> ${casts.length - 2})::bigint`);
        sets.push(`${column}_currency = (e.x -> 'v' ->> ${casts.length - 1})::text`);
        continue;
      }
      const cast = SET_CASTS[FIELD_TYPES[field.type].kind];
      if (cast === undefined) throw new Error(`field ${field.key} has no computed type`);
      casts.push(cast);
      sets.push(`${column} = (e.x -> 'v' ->> ${casts.length - 1})::${cast}`);
    }
    const columnIds = new Set(columns.map((f) => f.id));
    let anyJson = false;
    const elements = rows.map((p) => {
      const v: unknown[] = [];
      const json: Record<string, unknown> = {};
      for (const field of columns) {
        const value = Object.hasOwn(p.patch, field.id) ? p.patch[field.id] : null;
        if (field.type === 'money') {
          const money = value as Money | null;
          v.push(money ? money.amount : null, money ? money.currency : null);
        } else v.push(value);
      }
      for (const [fieldId, value] of Object.entries(p.patch)) {
        if (!columnIds.has(fieldId)) json[fieldId] = value;
      }
      if (Object.keys(json).length > 0) anyJson = true;
      return { id: p.id, json, v };
    });
    if (anyJson) {
      // A row whose patch has no such value keeps its `data` (or `extra`) as it is.
      sets.push(
        `${data} = case when e.x -> 'json' = '{}'::jsonb then r.${data}
                   else jsonb_strip_nulls(r.${data} || (e.x -> 'json')) end`,
      );
    }
    const written = await tx.query<StoredRow & Record<string, unknown>>(
      `update ${tableOf(type)} as r set ${sets.join(', ')}
         from jsonb_array_elements($1::jsonb) as e(x)
        where r.tenant_id = $3::uuid and r.type_id = $2::uuid and r.id = (e.x ->> 'id')::uuid
          and r.deleted_at is null
        returning ${rowColumns(type)}`,
      [JSON.stringify(elements), type.id, tx.tenantId],
    );
    for (const raw of written) out.set(raw.id, raw.vals ?? {});
  }
  return out;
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
  /** Records per slice: 1 to `RECALC_PAGE_MAX` (a slice of `job` fields takes at most 100). */
  limit: number;
}

export interface RecalcResult {
  /** True when a field is still `filling` after this slice: call again. */
  more: boolean;
}

/** The most records one slice of the recalculation of `job` fields computes (design 4.7). */
export const RECALC_JOB_PAGE_MAX = 100;

interface Slice {
  fieldIds: string[];
  count: number;
  changed: string[];
  ready: string[];
  more: boolean;
  /**
   * Other record types with a `job` field that reads a field this slice made `ready`: the caller
   * queues `formula.recalc` for each in the same change (their recalculation waited for it).
   */
  queue: string[];
}

/** The `job` fields of a type with the hash of their current formula. */
function jobHashes(schema: SchemaView, typeId: string): Map<string, string> {
  const out = new Map<string, string>();
  const plans = plansOf(schema);
  for (const [fieldId, p] of plans.types.get(typeId)?.computed ?? []) {
    if (p.mode !== 'job') continue;
    const hash = formulaHash(plans, fieldId);
    if (hash !== undefined) out.set(fieldId, hash);
  }
  return out;
}

/** The record types, in id order, with a `job` field that reads one of `fieldIds`. */
function readersOf(schema: SchemaView, fieldIds: readonly string[]): string[] {
  if (fieldIds.length === 0) return [];
  const plans = plansOf(schema);
  const done = new Set(fieldIds);
  const out: string[] = [];
  for (const [typeId, tp] of plans.types) {
    for (const [fieldId, p] of tp.computed) {
      if (p.mode !== 'job') continue;
      if ((plans.fields.get(fieldId)?.reads ?? []).some((id) => done.has(id))) {
        out.push(typeId);
        break;
      }
    }
  }
  return out.sort();
}

/**
 * The rows of `rows` (`filling` fields of one type) whose fields can be computed now: every
 * computed field a field reads is `ready` with the hash of its current formula, or is itself one
 * of these fields (computed in the same slice, in dependency order). A field that reads a field
 * still being recalculated waits: a value read from half old, half new records would be stored
 * as if it were right (and a rollup over a field that is not ready is refused, design 2.22). The
 * slice that makes the field it reads `ready` queues its type again (`Slice.queue`).
 */
async function computableRows(
  tx: SqlRunner & { readonly tenantId: string },
  schema: SchemaView,
  rows: readonly FillingRow[],
): Promise<FillingRow[]> {
  const plans = plansOf(schema);
  const ok = new Set(rows.map((r) => r.field_id));
  const inputs = new Set<string>();
  for (const r of rows) {
    for (const id of plans.fields.get(r.field_id)?.reads ?? []) if (!ok.has(id)) inputs.add(id);
  }
  const ready = new Set<string>();
  if (inputs.size > 0) {
    const states = await tx.query<StateRow & { state: string } & Record<string, unknown>>(
      `select c.field_id::text as field_id, c.type_id::text as type_id, c.formula_hash, c.state
         from tenant.computed_fields c
        where c.tenant_id = $1::uuid and c.field_id = any($2::uuid[])`,
      [tx.tenantId, [...inputs]],
    );
    for (const s of states) {
      if (s.state === 'ready' && s.formula_hash === formulaHash(plans, s.field_id)) {
        ready.add(s.field_id);
      }
    }
  }
  for (let again = true; again; ) {
    again = false;
    for (const id of [...ok]) {
      const reads = plans.fields.get(id)?.reads ?? [];
      if (reads.some((x) => !ready.has(x) && !ok.has(x))) {
        ok.delete(id);
        again = true;
      }
    }
  }
  return rows.filter((r) => ok.has(r.field_id));
}

/** The smallest cursor of `rows`, or null when one of them starts from the first record. */
const startOf = (rows: readonly FillingRow[]): string | null =>
  rows.some((r) => r.cursor === null)
    ? null
    : (rows.map((r) => r.cursor as string).sort()[0] as string);

/**
 * Moves the rows of `rows` (`filling` fields of `typeId`) past the records `ids` of the slice
 * (in `id` order, after `start`): each field's `cursor` and `done` advance and `total` is set
 * when it has none; when no live record is left after the last id, the fields become `ready`
 * with `finished_at`. Resolves to the fields made ready and whether the end was reached.
 */
async function advanceRows(
  tx: SqlRunner & { readonly tenantId: string },
  table: string,
  typeId: string,
  rows: readonly FillingRow[],
  ids: readonly string[],
  start: string | null,
): Promise<{ ready: string[]; atEnd: boolean }> {
  const last = ids.at(-1) ?? start;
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
  const lastId = ids.at(-1);
  for (const r of rows) {
    const done = ids.filter((id) => r.cursor === null || id > r.cursor).length;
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
  return { ready, atEnd };
}

/** The events of a slice of the recalculation of `typeId` (design 2.23, 4.7). */
function sliceEvents(typeId: string, s: Slice): OutboxEvent[] {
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
}

/**
 * One slice of the recalculation of type `typeId` (design 2.22, 2.23; records.md §6.15), a system
 * write without a policy. The fields are the type's stored fields whose row of `computed_fields`
 * is `filling` with the hash of the current formula of `ctx.schema`: first its `save` fields;
 * once none of them is `filling`, its `job` fields.
 *
 * A slice of `save` fields is one `commitChange` (action `formula.recalculated`, audit detail
 * `{ typeId, fieldIds, count }`, no value): the rows of those fields are read `for update`; up to
 * `limit` live records after the smallest `cursor` are read in `id` order `for update`, so a save
 * waits for the slice or the slice reads the saved row; each field is computed, in `order`, for
 * the records above its own cursor, with the evaluation of `computeStored` (`currency_mix` gives
 * no value); the values that changed are written by `writeComputed`; each field's `cursor` and
 * `done` advance and `total` is set when it has none. A field with no live record left after its
 * cursor becomes `ready` with `finished_at` in the same change. The cursor also passes the records
 * `writeComputed` leaves as they are: a posted document and its lines keep the values they were
 * posted with. The documents of a page of lines are locked before the lines; a page of documents is
 * locked in `id` order, as every change that locks several documents does.
 *
 * A slice of `job` fields (values from other records) is the same change over at most
 * `RECALC_JOB_PAGE_MAX` records, computed by `computeJobValues` as the system; only the fields
 * whose inputs are ready take part (`computableRows`): a field that reads a field still
 * `filling` waits, and the slice that makes that field `ready` names the waiting field's type in
 * `Slice.queue` (the job `formula.recalc` queues it again in the same change).
 *
 * Events: `formula.values.changed { typeId, ids }` when a value changed (so the `job` fields that
 * read them follow, `formula.recompute`), `formula.recalculated { typeId, fieldIds }` when fields
 * became ready, otherwise `formula.recalc.progress { typeId, fieldIds, count }`. A type that is
 * not in the schema, or has no such field, writes nothing. `more` is true while a field of the
 * type that can be computed is still `filling`.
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
  const jobs = jobHashes(ctx.schema, typeId);
  if (hashes.size === 0 && jobs.size === 0) return nothing;
  const [pending, pendingJobs] = await ctx.db.read(async (tx) => [
    hashes.size === 0 ? [] : await fillingRows(tx, typeId, hashes, false),
    jobs.size === 0 ? [] : await fillingRows(tx, typeId, jobs, false),
  ]);
  if (pending.length === 0) {
    if (pendingJobs.length === 0) return nothing;
    return recalcJobSlice(ctx, type, jobs, Math.min(limit, RECALC_JOB_PAGE_MAX));
  }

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
      const start = startOf(rows);
      const page = [typeId, start, limit];
      let records: StoredRow[];
      if (typedTableOf(type)?.parent) {
        const next = await tx.query<{ id: string }>(
          `select r.id::text as id from ${table} r
            where r.type_id = $1::uuid and r.deleted_at is null
              and ($2::uuid is null or r.id > $2::uuid)
            order by r.id
            limit $3::int`,
          page,
        );
        const ids = next.map((r) => r.id);
        ({ rows: records } = await lockWithParents(tx, type, ids));
      } else {
        records = await tx.query<StoredRow & Record<string, unknown>>(
          `select ${rowColumns(type)} from ${table} r
          where r.type_id = $1::uuid and r.deleted_at is null
            and ($2::uuid is null or r.id > $2::uuid)
          order by r.id
          limit $3::int
          for update of r`,
          page,
        );
      }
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
      const ids = records.map((r) => r.id);
      const { ready, atEnd } = await advanceRows(tx, table, typeId, rows, ids, start);
      return {
        fieldIds: rows.map((r) => r.field_id),
        count: records.length,
        changed,
        ready,
        // The type's own `job` fields come next, in the following runs.
        more: !atEnd || pendingJobs.length > 0,
        queue: readersOf(ctx.schema, ready).filter((id) => id !== typeId),
      };
    },
    audit: (s) => ({ typeId, fieldIds: s.fieldIds, count: s.count }),
    events: (s) => sliceEvents(typeId, s),
  };
  try {
    const slice = await commitOf(ctx)(change);
    return { more: slice.more };
  } catch (error) {
    if (error instanceof NothingToDo) return nothing;
    throw error;
  }
}

/** The slice of `job` fields of `recalcComputed` (see there), at most `limit` records. */
async function recalcJobSlice(
  ctx: SystemWriteContext,
  type: RecordTypeDef,
  jobs: ReadonlyMap<string, string>,
  limit: number,
): Promise<RecalcResult> {
  const typeId = type.id;
  const actor = systemActor(ctx, RECALC_REQUEST);
  // `job` values are computed as the system (design 2.25): nothing is hidden from the loader.
  const store: StoreContext = {
    db: ctx.db,
    schema: ctx.schema,
    policy: systemPolicy(),
    actor,
    now: ctx.now ?? (() => new Date()),
  };
  const change: Change<Slice> = {
    actor,
    action: 'formula.recalculated',
    object: { kind: 'type', id: typeId },
    authorize: async () => {},
    validate: async () => {},
    apply: async (tx) => {
      const filling = await fillingRows(tx, typeId, jobs, true);
      // Nothing computable: the slice that makes what they read `ready` queues the type again.
      const rows = await computableRows(tx, ctx.schema, filling);
      if (rows.length === 0) throw new NothingToDo();
      const table = tableOf(type);
      const start = startOf(rows);
      const records = await tx.query<{ id: string }>(
        `select r.id::text as id from ${table} r
          where r.type_id = $1::uuid and r.deleted_at is null
            and ($2::uuid is null or r.id > $2::uuid)
          order by r.id
          limit $3::int`,
        [typeId, start, limit],
      );
      const ids = records.map((r) => r.id);
      // Locks the records, computes the fields in dependency order with the `save` fields that
      // read them, writes through `writeComputed` and keeps `formula_links`.
      const { changed } = await computeJobValues(
        store,
        tx,
        type,
        ids,
        rows.map((r) => r.field_id),
      );
      const { ready, atEnd } = await advanceRows(tx, table, typeId, rows, ids, start);
      const readers = readersOf(ctx.schema, ready);
      return {
        fieldIds: rows.map((r) => r.field_id),
        count: ids.length,
        changed,
        ready,
        // A field of this type that waited for one made ready here goes on in the next run.
        more: !atEnd || (readers.includes(typeId) && filling.length > rows.length),
        queue: readers.filter((id) => id !== typeId),
      };
    },
    audit: (s) => ({ typeId, fieldIds: s.fieldIds, count: s.count }),
    events: (s) => sliceEvents(typeId, s),
  };
  try {
    const slice = await commitOf(ctx)(change);
    return { more: slice.more };
  } catch (error) {
    if (error instanceof NothingToDo) return { more: false };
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

/** The stored formulas of `schema` (`save` and `job` fields), each with its type and hash. */
function storedFormulas(schema: SchemaView): Map<string, { typeId: string; hash: string }> {
  const plans = plansOf(schema);
  const out = new Map<string, { typeId: string; hash: string }>();
  for (const [typeId, tp] of plans.types) {
    for (const [fieldId, p] of tp.computed) {
      if (p.mode !== 'save' && p.mode !== 'job') continue;
      const hash = formulaHash(plans, fieldId);
      if (hash !== undefined) out.set(fieldId, { typeId, hash });
    }
  }
  return out;
}

function reconcileDiff(
  wanted: ReturnType<typeof storedFormulas>,
  rows: readonly StateRow[],
): FormulaReconcilePlan {
  const byField = new Map(rows.map((r) => [r.field_id, r]));
  const filling: FormulaReconcilePlan['filling'] = [];
  for (const [fieldId, w] of wanted) {
    const row = byField.get(fieldId);
    if (row === undefined || row.formula_hash !== w.hash || row.type_id !== w.typeId) {
      filling.push({ fieldId, typeId: w.typeId });
    }
  }
  const removed = rows.filter((r) => !wanted.has(r.field_id)).map((r) => r.field_id);
  return { filling, removed };
}

const STATE_ROWS = `select c.field_id::text as field_id, c.type_id::text as type_id, c.formula_hash
  from tenant.computed_fields c where c.tenant_id = $1::uuid order by c.field_id`;

/**
 * Brings the rows of `computed_fields` in line with the stored formulas of `ctx.schema` (design
 * 2.22, 4.7 `formula.reconcile`), a system write without a policy. A stored field (`save` or
 * `job`) without a row, or whose row has another hash, gets the row `filling` with `cursor` null,
 * `done` 0, no `total`, no `error`, `started_at` now; a row whose field is gone, has no formula or
 * is computed on read is deleted (the stored values stay). When nothing differs nothing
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
          [tx.tenantId, fieldId, typeId, wanted.get(fieldId)?.hash],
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
 * is never handed to the caller of the write: only rules and `job` values read it, and platform
 * code through `systemReads` (`system-read.ts`), which answers for whom it reads.
 */
export function systemReader(
  ctx: Omit<StoreContext, 'db' | 'policy'>,
  tx: TenantReadTx,
): SystemReader {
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
    // A transaction of a reporting handle stays one (`readsCopy`); a write never is.
    ...(tx.source === undefined ? {} : { copy: 'reporting' as const }),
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
 * the issue `{ path: rule.fieldId ?? '', code: 'rule_failed', ruleId }` (`path: ''` also when
 * `rule.fieldId` is a field the saver's policy hides, so a refusal never names it); an evaluation
 * error, an input that could not be read in full (`partial`), or a refusal of the store while its
 * inputs load, `code: 'rule_error'`: a rule never passes by failing. All failed rules are thrown together as one `ValidationError`, whose issues carry no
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
  const hidden = hiddenFieldsOf(ctx.policy, type);
  for (const rule of rules) {
    const path = rule.fieldId === undefined || hidden.has(rule.fieldId) ? '' : rule.fieldId;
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

// ---------- Keeping values from other records current (design 2.21, 4.7 "Jobs"; Q7.64) ----------

/** The most records one call of `recomputeChanged` (one run of `formula.recompute`) computes. */
export const RECOMPUTE_PAGE_MAX = 200;
const RECOMPUTE_REQUEST = 'formula.recompute';

/**
 * Why the records changed: `saved` (created or updated: their own `job` fields are computed
 * too), `deleted` (only what they were a source of), `values` (computed values changed by the
 * system, `formula.values.changed`: their own `job` fields that read a computed field of their
 * own type are computed too).
 */
export type RecomputeCause = 'saved' | 'deleted' | 'values';
export const RECOMPUTE_CAUSES: readonly RecomputeCause[] = ['saved', 'deleted', 'values'];

/** Where a call stopped: the stage (see `recomputeStages`) and the last record id done in it. */
export interface RecomputeNext {
  stage: number;
  cursor: string | null;
}

export interface RecomputeInput {
  /** The type of the records that changed. */
  typeId: string;
  /**
   * The records that changed, every one of them: an event names as many as its change wrote (a
   * run of `computeJobValues` may change up to 1,000 records of a type), and a record left out
   * would leave the values that read it stale.
   */
  ids: readonly string[];
  cause: RecomputeCause;
  /** Where an earlier call stopped; default the start. */
  from?: RecomputeNext;
  /** Records computed by this call: 1 to `RECOMPUTE_PAGE_MAX`. */
  limit: number;
}

export interface RecomputeResult {
  /** The records computed (asked for; `computeJobValues` may add records a moved line left). */
  computed: number;
  /** Per record type, the ids whose stored values changed. */
  changed: { typeId: string; ids: string[] }[];
  /** Where the next call goes on; null when every target was computed. */
  next: RecomputeNext | null;
}

/**
 * One reference field walked back from the changed records to the records that read them:
 * `pointing` (a field of the reading side pointing at the changed side: `customer.country`, the
 * invoices whose `customer` is the changed customer), `pointed` (a field of the changed side
 * pointing at the reading side: a rollup, the invoice a changed line names) or `both` (a field
 * of a type pointing at its own type, whose direction the path does not tell).
 */
interface Hop {
  fieldId: string;
  back: 'pointing' | 'pointed' | 'both';
}

/** A group of records `recomputeChanged` computes: of one type, the `job` fields named. */
interface Stage {
  typeId: string;
  /** The `job` fields computed; undefined: all of the type. */
  fieldIds: string[] | undefined;
  /** The changed records themselves (`ids`), not records found through links. */
  self: boolean;
  /** The paths from the reading type to the changed type, each with the fields that read it. */
  paths: { hops: Hop[]; fieldIds: string[] }[];
}

/**
 * The reference fields of `via` (from type `from`, walked as `FormulaSource.via` is), each with
 * the direction it is walked back in; null when the path does not end at type `to` or names a
 * field that is no reference of the schema.
 */
function hopsOf(
  schema: SchemaView,
  from: string,
  via: readonly string[],
  to: string,
): Hop[] | null {
  const owners = new Map<string, { typeId: string; field: FieldDef }>();
  for (const t of schema.types)
    for (const f of t.fields) owners.set(f.id, { typeId: t.id, field: f });
  const hops: Hop[] = [];
  let here = from;
  for (const fieldId of via) {
    const at = owners.get(fieldId);
    const target = at?.field.targetTypeId;
    if (at === undefined || typeof target !== 'string') return null;
    const forward = at.typeId === here;
    const backward = target === here;
    if (forward && backward) {
      hops.push({ fieldId, back: 'both' });
    } else if (forward) {
      hops.push({ fieldId, back: 'pointing' });
      here = target;
    } else if (backward) {
      hops.push({ fieldId, back: 'pointed' });
      here = at.typeId;
    } else {
      return null;
    }
  }
  return here === to ? hops : null;
}

/**
 * The groups of records a change of records of `typeId` reaches, in a fixed order (so a later
 * call goes on where an earlier one stopped): first the records themselves when their type has
 * `job` fields to compute for `cause`; then, per type in id order with a `job` field that reads
 * records of `typeId` (`sources` of `plansOf`), the records that read them.
 */
function recomputeStages(schema: SchemaView, typeId: string, cause: RecomputeCause): Stage[] {
  const plans = plansOf(schema);
  const stages: Stage[] = [];
  const own = plans.types.get(typeId);
  if (own !== undefined && cause !== 'deleted') {
    const jobs = [...own.computed].filter(([, p]) => p.mode === 'job').map(([id]) => id);
    // A system change of computed values reaches the record's own `job` fields only through a
    // computed field of its own type they read; the rest of the record did not change.
    const fields =
      cause === 'values'
        ? jobs.filter((id) =>
            (plans.fields.get(id)?.reads ?? []).some((r) => plans.fields.get(r)?.typeId === typeId),
          )
        : jobs;
    if (fields.length > 0) {
      stages.push({
        typeId,
        fieldIds: cause === 'values' ? fields : undefined,
        self: true,
        paths: [],
      });
    }
  }
  for (const target of [...plans.types.keys()].sort()) {
    const sources = plans.types.get(target)?.sources.get(typeId) ?? [];
    const byVia = new Map<string, { hops: Hop[]; fieldIds: string[] }>();
    for (const s of sources) {
      const hops = hopsOf(schema, target, s.via, typeId);
      if (hops === null || hops.length === 0) continue;
      const key = s.via.join('/');
      const path = byVia.get(key) ?? { hops, fieldIds: [] };
      if (!path.fieldIds.includes(s.fieldId)) path.fieldIds.push(s.fieldId);
      byVia.set(key, path);
    }
    if (byVia.size === 0) continue;
    const paths = [...byVia.values()];
    const fieldIds = [...new Set(paths.flatMap((p) => p.fieldIds))].sort();
    stages.push({ typeId: target, fieldIds, self: false, paths });
  }
  return stages;
}

/** True when a change of records of `typeId` can change a stored `job` value (`recomputeStages`). */
export function recomputeReaches(schema: SchemaView, typeId: string): boolean {
  const plans = plansOf(schema);
  for (const tp of plans.types.values()) if ((tp.sources.get(typeId) ?? []).length > 0) return true;
  const own = plans.types.get(typeId);
  return own !== undefined && [...own.computed.values()].some((p) => p.mode === 'job');
}

/**
 * One reference hop walked back from the records `from`, through `tenant.record_links` (written
 * in the save transaction, so never behind as the record index may be): `pointing` gives the
 * records whose field points at one of `from`, `pointed` the records `from` point at. For the
 * first hop of a rollup (`links` names its `job` fields), also the records `tenant.formula_links`
 * says counted one of `from` last: a line moved away or deleted still reaches its old invoice.
 * With `page`, only ids after `page.after`, at most `page.n`, in id order.
 */
async function hopBack(
  tx: TenantWriteTx,
  hop: Hop,
  from: readonly string[],
  links: readonly string[] | null,
  page: { after: string | null; n: number } | null,
): Promise<string[]> {
  // Only the parameters a statement uses are passed: an unused one has no type.
  const params: unknown[] = [tx.tenantId, hop.fieldId, [...from]];
  const parts: string[] = [];
  if (hop.back !== 'pointed') {
    parts.push(`select l.from_record_id as id from tenant.record_links l
       where l.tenant_id = $1::uuid and l.field_id = $2::uuid and l.to_record_id = any($3::uuid[])`);
  }
  if (hop.back !== 'pointing') {
    parts.push(`select l.to_record_id as id from tenant.record_links l
       where l.tenant_id = $1::uuid and l.field_id = $2::uuid and l.from_record_id = any($3::uuid[])`);
    if (links !== null && links.length > 0) {
      params.push([...links]);
      parts.push(`select f.target_record_id as id from tenant.formula_links f
         where f.tenant_id = $1::uuid and f.field_id = any($${params.length}::uuid[])
           and f.source_record_id = any($3::uuid[])`);
    }
  }
  let tail = '';
  if (page !== null) {
    params.push(page.after);
    const at = params.length;
    params.push(page.n);
    tail = `where ($${at}::uuid is null or t.id > $${at}::uuid)
      order by 1 limit $${params.length}::int`;
  }
  const rows = await tx.query<{ id: string }>(
    `select distinct t.id::text as id from (${parts.join('\n union all ')}) t ${tail}`,
    params,
  );
  return rows.map((r) => r.id);
}

/**
 * The records of `stage` after `after`, at most `n`, in id order: the changed records themselves,
 * or the records found by walking each path back from them (the last hop paged in SQL).
 */
async function stageTargets(
  tx: TenantWriteTx,
  stage: Stage,
  ids: readonly string[],
  after: string | null,
  n: number,
): Promise<string[]> {
  if (stage.self) return ids.filter((id) => after === null || id > after).slice(0, n);
  const out = new Set<string>();
  for (const path of stage.paths) {
    let set: string[] = [...ids];
    for (let i = path.hops.length - 1; i >= 0 && set.length > 0; i -= 1) {
      const first = i === 0;
      set = await hopBack(
        tx,
        path.hops[i] as Hop,
        set,
        first ? path.fieldIds : null,
        first ? { after, n } : null,
      );
    }
    for (const id of set) out.add(id);
  }
  return [...out].sort().slice(0, n);
}

/**
 * The `job` fields of `typeId` among `fieldIds` (undefined: all of them) that `recomputeChanged`
 * computes now: not those `filling` with the hash of their current formula that read a computed
 * field still being recalculated (`computableRows`). Such a field waits for that field, as its
 * recalculation does, and is computed for every record from the first one once that field is
 * `ready` (the slice that makes it ready queues its type), so leaving it out loses nothing; computing
 * it would read the field that is not ready, which the store refuses (`field_not_ready`, design
 * 2.22), and the run would fail until the recalculation ended (T07DS12a). `fieldIds` itself when
 * no field waits. Which fields wait is decided over every `filling` `job` field of the type, as a
 * slice of the recalculation decides it, not over `fieldIds` alone: a field that reads a `filling`
 * `job` field of its own type that can be computed is computed with it and does not wait, so a
 * record the recalculation has passed gets its new value (T07DS12a review).
 */
async function notWaiting(
  tx: TenantWriteTx,
  schema: SchemaView,
  typeId: string,
  fieldIds: string[] | undefined,
): Promise<string[] | undefined> {
  const hashes = jobHashes(schema, typeId);
  if (hashes.size === 0) return fieldIds;
  if (fieldIds !== undefined && !fieldIds.some((id) => hashes.has(id))) return fieldIds;
  const filling = await fillingRows(tx, typeId, hashes, false);
  if (filling.length === 0) return fieldIds;
  const computable = new Set((await computableRows(tx, schema, filling)).map((r) => r.field_id));
  const waiting = new Set(
    filling.filter((r) => !computable.has(r.field_id)).map((r) => r.field_id),
  );
  if (waiting.size === 0) return fieldIds;
  const all = [...(typePlans(schema, typeId)?.computed ?? [])]
    .filter(([, p]) => p.mode === 'job')
    .map(([id]) => id);
  return (fieldIds ?? all).filter((id) => !waiting.has(id));
}

interface RecomputeRun {
  count: number;
  links: number;
  changed: { typeId: string; ids: string[] }[];
  next: RecomputeNext | null;
}

/**
 * Keeps the stored `job` values that read records of `input.typeId` current after those records
 * changed (design 2.21, 4.7 `formula.recompute`; Q7.64), a system write without a policy: the
 * values are computed as the system (design 2.25), whoever changed the records.
 *
 * The records computed are, in the order of `recomputeStages`: the changed records themselves
 * (on `saved` every `job` field of their type, so a new invoice gets its total and an invoice
 * whose customer is repointed the new `customer.country`; on `values` the `job` fields that read
 * a computed field of their own type); then the records that read them, found by walking each
 * `FormulaSource.via` back through `tenant.record_links` and, for a rollup, `tenant.formula_links`
 * (a line moved to another invoice reaches both, a deleted line its old one). Never through the
 * record index, which may not be ready. Ids are looked up in the tenant of `ctx.db` only: an id
 * of another tenant finds nothing. A `job` field `filling` that waits for a computed field being
 * recalculated is left to its own recalculation (`notWaiting`).
 *
 * At most `input.limit` records per call, from `input.from` on, computed by `computeJobValues` in
 * one `commitChange` (action `formula.recomputed`, object the type, audit `{ typeId, count,
 * changed }` without a value). Events: one `formula.values.changed { typeId, ids }` per type
 * whose values changed (so chained values follow; they end, `formula_cycle` refuses cycles across
 * types), otherwise `formula.recomputed { typeId, count }`. A call that changes nothing and has
 * nothing left writes nothing (no audit row, no event); one with something left commits even
 * when nothing changed, so the caller can queue the rest in the same change (`next`).
 */
export async function recomputeChanged(
  ctx: SystemWriteContext,
  input: RecomputeInput,
): Promise<RecomputeResult> {
  const { typeId, cause, limit } = input ?? ({} as RecomputeInput);
  if (!Number.isInteger(limit) || limit < 1 || limit > RECOMPUTE_PAGE_MAX) {
    throw new RangeError(`recomputeChanged: limit is a whole number, 1 to ${RECOMPUTE_PAGE_MAX}`);
  }
  const none: RecomputeResult = { computed: 0, changed: [], next: null };
  if (typeof typeId !== 'string' || !UUID.test(typeId)) return none;
  if (!RECOMPUTE_CAUSES.includes(cause)) return none;
  const given = Array.isArray(input.ids) ? input.ids : [];
  const ids = [...new Set(given.filter((id) => typeof id === 'string' && UUID.test(id)))].sort();
  if (ids.length === 0) return none;
  const stages = recomputeStages(ctx.schema, typeId, cause);
  const from = input.from;
  const first =
    Number.isInteger(from?.stage) && (from?.stage as number) >= 0 ? (from?.stage as number) : 0;
  const after = typeof from?.cursor === 'string' && UUID.test(from.cursor) ? from.cursor : null;
  if (first >= stages.length) return none;

  const actor = systemActor(ctx, RECOMPUTE_REQUEST);
  const store: StoreContext = {
    db: ctx.db,
    schema: ctx.schema,
    policy: systemPolicy(),
    actor,
    now: ctx.now ?? (() => new Date()),
  };
  const change: Change<RecomputeRun> = {
    actor,
    action: RECOMPUTE_ACTION,
    object: { kind: 'type', id: typeId },
    authorize: async () => {},
    validate: async () => {},
    apply: async (tx) => {
      const work: { stage: Stage; ids: string[] }[] = [];
      let next: RecomputeNext | null = null;
      let budget = limit;
      let stage = first;
      let cursor = after;
      while (stage < stages.length) {
        if (budget === 0) {
          next = { stage, cursor };
          break;
        }
        const current = stages[stage] as Stage;
        const found = await stageTargets(tx, current, ids, cursor, budget + 1);
        const take = found.slice(0, budget);
        if (take.length > 0) work.push({ stage: current, ids: take });
        budget -= take.length;
        if (found.length > take.length) {
          next = { stage, cursor: take.at(-1) ?? cursor };
          break;
        }
        stage += 1;
        cursor = null;
      }
      const changed = new Map<string, string[]>();
      let links = 0;
      let count = 0;
      for (const w of work) {
        const type = ctx.schema.types.find((t) => t.id === w.stage.typeId);
        if (type === undefined) continue;
        const fieldIds = await notWaiting(tx, ctx.schema, type.id, w.stage.fieldIds);
        if (fieldIds !== undefined && fieldIds.length === 0) {
          count += w.ids.length;
          continue;
        }
        const r = await computeJobValues(store, tx, type, w.ids, fieldIds);
        count += w.ids.length;
        links += r.links;
        const list = changed.get(type.id) ?? [];
        for (const id of r.changed) if (!list.includes(id)) list.push(id);
        if (list.length > 0) changed.set(type.id, list);
      }
      if (changed.size === 0 && links === 0 && next === null) throw new NothingToDo();
      return {
        count,
        links,
        changed: [...changed].map(([t, list]) => ({ typeId: t, ids: list })),
        next,
      };
    },
    audit: (r) => ({
      typeId,
      count: r.count,
      changed: r.changed.reduce((n, c) => n + c.ids.length, 0),
    }),
    events: (r) =>
      r.changed.length > 0
        ? r.changed.map((c) => ({
            topic: FORMULA_VALUES_CHANGED,
            payload: { typeId: c.typeId, ids: c.ids },
          }))
        : [{ topic: FORMULA_RECOMPUTED, payload: { typeId, count: r.count } }],
  };
  try {
    const r = await commitOf(ctx)(change);
    return { computed: r.count, changed: r.changed, next: r.next };
  } catch (e) {
    if (e instanceof NothingToDo) return none;
    throw e;
  }
}
