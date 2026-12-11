// Readiness of stored computed fields (docs/design/part-07.md 2.21, 2.22, 3.3, 4.7 "Reads"). A
// stored computed field (mode `save` or `job`) is ready when its row of `tenant.computed_fields`
// has the hash of the current formula (`formulaHash` of `plansOf`) and state `ready`. Until then
// nothing filters, sorts, groups or totals on it (`FieldNotReadyError`), and a read shows the
// value of a `save` field computed from the row just read (`overlayFilling`). A field computed on
// read (`read`) has no stored value: the resolver of a query treats it as a field the type does
// not have. Every statement here runs on the tenant transaction it is given.
import { type SqlRunner, ValidationError } from '@erp/db';
import { evaluatePlan } from '@erp/formula/eval';
import {
  ExprError,
  type FieldDef,
  type RecordRow,
  type RecordTypeDef,
  type SchemaView,
} from '../contract.ts';
import { formulaHash, plansOf, type TypeFormulaPlans } from '../formula/plans.ts';
import { rowContext } from '../formula/row.ts';
import { currencyDigits, fromFValue } from '../formula/values.ts';
import {
  type ReadAccess,
  readAccessOrNull,
  rowColumns,
  type StoreContext,
  tableOf,
} from './get.ts';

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
