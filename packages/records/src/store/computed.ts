// Readiness of stored computed fields (docs/design/part-07.md 2.21, 2.22, 3.3, 4.7 "Reads"). A
// stored computed field (mode `save` or `job`) is ready when its row of `tenant.computed_fields`
// has the hash of the current formula (`formulaHash` of `plansOf`) and state `ready`. Until then
// nothing filters, sorts, groups or totals on it (`FieldNotReadyError`), and a read shows the
// value of a `save` field computed from the row just read (`overlayFilling`). A field computed on
// read (`read`) has no stored value: the resolver of a query treats it as a field the type does
// not have. Every statement here runs on the tenant transaction it is given.
//
// Rules (design 2.24, 4.7; records.md §6.8, §6.9): `checkRules` reads the inputs of a type's
// rules as the system, through `systemReader`. That is the only use of `systemPolicy()` here.
import {
  type SqlRunner,
  type TenantDb,
  type TenantReadTx,
  ValidationError,
  type ValidationIssue,
} from '@erp/db';
import { evaluatePlan } from '@erp/formula/eval';
import {
  ExprError,
  FIELD_TYPES,
  type FieldDef,
  type FieldValue,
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
} from './get.ts';
import { list } from './list.ts';
import { sameValue } from './merge.ts';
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
  const out: Record<string, FieldValue | null> = {};
  if (plans === undefined || plans.order.length === 0) return out;
  const fields = new Map<string, FieldDef>(type.fields.map((f) => [f.id, f]));
  const now = ctx.now();
  const base = {
    now,
    today: now.toISOString().slice(0, 10),
    timeZone: 'UTC',
    userId: ctx.actor.userId,
    currencyDigits,
  };
  const whole: RecordRow = { ...row, values: { ...row.values } };
  for (const fieldId of plans.order) {
    const field = fields.get(fieldId);
    const plan = plans.computed.get(fieldId);
    if (field === undefined || plan === undefined || plan.mode !== 'save') continue;
    const result = evaluatePlan(plan.plan, rowContext(type, whole, base));
    if (result.error === 'currency_mix' && opts.system !== true) {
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
