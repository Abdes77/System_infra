// The read side shared by every query of the store, `get` and `getMany` (docs/contracts/records.md
// §6.1, §6.6, §6.10; docs/contracts/permissions.md §3, §5.1). Field SQL comes from `fieldSql`
// only; every read runs inside `db.read`; the access policy attaches in `readAccess` only.
//
// The seam (docs/design/part-02.md 2.15): `tableOf`, `indexTableOf` and `jsonRecordTable` are the
// only way to name a record table. They read the storage state of the running tenant transaction
// (`currentTenantStorage`) and throw outside one, so every statement that names a record table is
// built inside the transaction that runs it, and no such text is kept for another transaction.
import {
  type Actor,
  currentTenantStorage,
  ForbiddenError,
  type TenantDb,
  type TenantReadTx,
  type TenantWriteTx,
  ValidationError,
} from '@erp/db';
import {
  type AccessPolicy,
  type AccessRule,
  FIELD_TYPES,
  type FieldResolver,
  type FieldSql,
  GET_MANY_IDS_MAX,
  NotFoundError,
  type RecordRow,
  type RecordTypeDef,
  type SchemaView,
  type Values,
} from '../contract.ts';
import { fieldSql, hasLongText } from '../sql/field-sql.ts';
import { overlayFilling } from './computed.ts';
import { compileRule } from './condition.ts';

/** What every query of one store works with. */
export interface StoreContext {
  db: TenantDb;
  schema: SchemaView;
  policy: AccessPolicy;
  actor: Actor;
  now: () => Date;
  /** `RecordStoreDeps.beforeWrite`; asked by `withCommand`, before the command is claimed. */
  beforeWrite?: (tx: TenantWriteTx) => Promise<void>;
  /** The creator's primary org unit (`RecordStoreDeps.actorOrgUnitId`); absent: not loaded. */
  actorOrgUnitId?: string | null;
}

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
/** The form of a table name that may stand in SQL text. */
export const IDENT = /^[a-z][a-z0-9_]{0,62}$/;

/** The type of `typeId` in the schema of the store; `NotFoundError` otherwise (§6.1). */
export function typeOf(ctx: StoreContext, typeId: unknown): RecordTypeDef {
  const type =
    typeof typeId === 'string' ? ctx.schema.types.find((t) => t.id === typeId) : undefined;
  if (!type) throw new NotFoundError('unknown record type');
  return type;
}

/** True when the running tenant transaction's records are in the split tables; throws outside one. */
function splitLayout(): boolean {
  return currentTenantStorage().records === 'split';
}

/**
 * The table of the records of every `json` type for the running tenant transaction (§1.1):
 * `tenant.records_v2` in the `split` layout, `tenant.records` in `legacy` and `copying`. For code
 * that has no type at hand. Throws outside a tenant transaction.
 */
export function jsonRecordTable(): string {
  return splitLayout() ? 'tenant.records_v2' : 'tenant.records';
}

/**
 * The record index table for the running tenant transaction: `tenant.record_index_v2` in the
 * `split` layout, `tenant.record_index` otherwise. Throws outside a tenant transaction.
 */
export function indexTableOf(): string {
  return splitLayout() ? 'tenant.record_index_v2' : 'tenant.record_index';
}

/**
 * The table of a type, for SQL text (§1.1, §1.5): for a `json` type the table of the running
 * tenant transaction's layout, for a typed type its own table. Throws outside a tenant
 * transaction, for a typed type too, so a call site outside its transaction shows itself.
 */
export function tableOf(type: RecordTypeDef): string {
  const json = jsonRecordTable();
  if (type.storage === 'json') return json;
  if (!type.table || !IDENT.test(type.table)) {
    throw new Error(`record type ${type.key} names no valid table`);
  }
  return `tenant."${type.table}"`;
}

/**
 * The condition that names the tenant of the transaction, for a statement that finds records `r` by
 * their ids; pushes its parameter. Row security asks the same of every row, but by a setting whose
 * value the planner does not know: without this it plans every partition of the split record table
 * (about 1.2 ms for 32 of them, against 0.1 ms for the tenant's own).
 */
export function ofTenant(tx: { tenantId: string }, params: unknown[]): string {
  return `r.tenant_id = $${params.push(tx.tenantId)}::uuid`;
}

/**
 * SQL of a `timestamptz` as UTC text ending in `Z`: `MS` is the stored date-time form of §2.1,
 * milliseconds, which every row shows; `US` is the whole value, microseconds, for what is compared
 * with the column again (the cursor of `list`, `cursor.ts`).
 */
export const utcText = (sql: string, precision: 'MS' | 'US' = 'MS') =>
  `to_char(${sql} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.${precision}"Z"')`;

/** SQL of one field value in its stored JSON form (§2.1); `NULL` without a value. */
function storedJson(f: FieldSql): string {
  switch (FIELD_TYPES[f.type].kind) {
    case 'money':
      return `jsonb_build_object('amount', ${f.sql}, 'currency', ${f.currencySql})`;
    case 'timestamptz':
      return `to_jsonb(${utcText(f.sql)})`;
    case 'jsonb':
      return f.sql;
    default:
      return `to_jsonb(${f.sql})`;
  }
}

/** The custom values of a row as one jsonb object keyed by field id (§1.4, §1.5). */
function valuesSql(type: RecordTypeDef): string {
  if (type.storage === 'json') {
    // In the split layout a long-text value is in `data_long` (a key there wins over one still in
    // `data`); a type the caller sees without a long-text field names no `data_long` (2.20).
    return splitLayout() && hasLongText(type) ? '(r.data || r.data_long)' : 'r.data';
  }
  const parts = ['r.extra'];
  for (const field of type.fields) {
    if (!field.column) continue;
    // fieldSql refuses a field id that is not a UUID, so the id is safe as a literal.
    const f = fieldSql(type, field.id);
    parts.push(
      `case when ${f.sql} is null then '{}'::jsonb else jsonb_build_object('${field.id}', ${storedJson(f)}) end`,
    );
  }
  return parts.join(' || ');
}

/**
 * The select list of a `RecordRow` over the row alias `r`. A read passes the type as the caller
 * sees it (`ReadAccess.visible`), a write the whole type.
 */
export function rowColumns(type: RecordTypeDef): string {
  return [
    'r.id::text as id',
    'r.owner_id::text as owner_id',
    `${utcText('r.created_at')} as created_at`,
    'r.created_by::text as created_by',
    `${utcText('r.updated_at')} as updated_at`,
    'r.updated_by::text as updated_by',
    'r.version',
    `${valuesSql(type)} as vals`,
  ].join(', ');
}

interface RawRow {
  id: string;
  owner_id: string | null;
  created_at: string;
  created_by: string | null;
  updated_at: string;
  updated_by: string | null;
  version: number;
  vals: Values;
}

/** A selected row as a `RecordRow`, with the values the caller may see. */
export function toRow(
  type: RecordTypeDef,
  raw: RawRow,
  access: Pick<ReadAccess, 'values'>,
): RecordRow {
  return {
    id: raw.id,
    typeId: type.id,
    ownerId: raw.owner_id,
    createdAt: raw.created_at,
    createdBy: raw.created_by,
    updatedAt: raw.updated_at,
    updatedBy: raw.updated_by,
    version: Number(raw.version),
    values: access.values(raw.vals ?? {}),
  };
}

/**
 * Planner settings of a read of the store, local to its read-only transaction. JIT compilation
 * is off: the statements of the store are of a known shape and short-lived, and compiling them
 * cost more than it saved (about 0.8 s of a 2.7 s grouped total over 2,000,000 records, K3 in
 * docs/KPI_LOG.md).
 *
 * `hashGroups` is for a grouped aggregate over all rows of a type (`totals`). The planner has no
 * statistics on a value inside `data` and guesses hundreds of thousands of groups, so it sorts
 * every row, `data` included, and spills the sort to disk; with sorting discouraged it groups
 * with a hash table per parallel worker, which still spills to disk when there really are that
 * many groups. Sorts it cannot avoid (the order of the groups) still run.
 *
 * `hashGroups` also lets that aggregate read the rows with at least `TOTALS_PARALLEL_WORKERS`
 * parallel workers (the server default is 2; never lowered below the server's own setting) and
 * prices the few partial groups a worker passes on at `TOTALS_PARALLEL_TUPLE_COST` (default
 * 0.1). The scan of a large type is bound by the work per row, so the leader and three workers
 * read it in about three quarters of the time of the leader and two, in both layouts (T02BS18
 * and the K3 repair, docs/ARCHITECTURE.md "K3 repair (track TK3)"). The default tuple cost
 * prices the partial groups as if there were hundreds of thousands (the guess above), which
 * leaves the parallel plan only 1.7% cheaper than a serial scan at three workers; the lower cost
 * is the real price of a few hundred partial groups. Not four workers: with the leader that is
 * five busy processes on the four CPUs K3 is measured on, no faster than four, and at the default
 * tuple cost the planner then picks the serial plan (about 2.4 s). Fairness: the workers come
 * from the server-wide pool (`max_parallel_workers`, 8 by default), so at most two totals over
 * large tables run with all their workers at once, and a later one runs with fewer or none, never
 * waiting. A list keeps the server's workers per gather (2 by default) and can be planned in
 * parallel too, and whether a plan is parallel depends on the size of the shared table the type
 * is stored in, not on the size of the type.
 */
export const TOTALS_PARALLEL_WORKERS = 3;
export const TOTALS_PARALLEL_TUPLE_COST = 0.01;

export async function readSettings(
  tx: TenantReadTx,
  opts: { hashGroups?: boolean } = {},
): Promise<void> {
  const settings = [`set_config('jit', 'off', true)`];
  if (opts.hashGroups) {
    settings.push(
      `set_config('enable_sort', 'off', true)`,
      `set_config('max_parallel_workers_per_gather', greatest(current_setting(` +
        `'max_parallel_workers_per_gather')::int, ${TOTALS_PARALLEL_WORKERS})::text, true)`,
      `set_config('parallel_tuple_cost', '${TOTALS_PARALLEL_TUPLE_COST}', true)`,
    );
  }
  await tx.query(`select ${settings.join(', ')}`);
}

/**
 * Where the access policy meets a read (docs/contracts/permissions.md §3): every query of the
 * store asks this once per type, before it validates anything of the query, and uses all its
 * members but `read`, which only stored totals need. `P` is the policy of the type, `H` the custom
 * fields of the type it hides.
 */
export interface ReadAccess {
  /** The fields a filter, a sort, a group or a measure may use: unknown and hidden ones are `unknown_field`. */
  resolve: FieldResolver;
  /** SQL conditions over `r` for the rows the caller may read (§3.2); pushes their parameters. */
  conditions(params: unknown[]): string[];
  /** The type as the caller sees it, without the fields hidden from them: what `rowColumns` takes. */
  visible: RecordTypeDef;
  /** The values the caller may see: fields of the type that are not hidden (§3.4). */
  values(values: Values): Values;
  /**
   * The rule `conditions` was compiled from: what stored totals reduce (`rollup/store-totals.ts`).
   * Absent when `conditions` hold more than that rule (a named action's, `actionAccess`): stored
   * totals then reduce nothing and never answer.
   */
  read?: AccessRule;
}

/**
 * The read access of the store's policy to a type, or null when the type is not readable
 * (§3.1): no policy, `read.allow` not `true`, or a read condition that does not compile.
 */
export function readAccessOrNull(ctx: StoreContext, type: RecordTypeDef): ReadAccess | null {
  const rule = ctx.policy.types[type.id] ?? ctx.policy.all;
  if (rule?.read?.allow !== true) return null;
  const fieldIds = new Set(type.fields.map((f) => f.id));
  const hidden = new Set(
    (Array.isArray(rule.hidden) ? rule.hidden : []).filter((id) => fieldIds.has(id)),
  );
  // The type as the caller sees it: a hidden field resolves exactly like a field the type does
  // not have, so a request that names one gets the same refusal, message included (§3.5).
  const visible: RecordTypeDef =
    hidden.size === 0 ? type : { ...type, fields: type.fields.filter((f) => !hidden.has(f.id)) };

  // The read condition is over all fields of the type, hidden ones included, with the scope of
  // §1.5 only: the variables of a query never reach it (§3.3).
  // `when` or any link-rule branch (design part 12, 2.9); a rule that does not compile never
  // allows.
  const compiled = compileRule(ctx, type, rule.read);
  if (compiled === null) return null;
  const condition = compiled.condition;

  const shown = new Set([...fieldIds].filter((id) => !hidden.has(id)));
  return {
    read: rule.read,
    visible,
    resolve: (ref) => fieldSql(visible, ref),
    conditions: (params) => (condition ? [condition(params)] : []),
    values: (values) => Object.fromEntries(Object.entries(values).filter(([id]) => shown.has(id))),
  };
}

/** The read access of the store's policy to a type; `ForbiddenError` when it is not readable. */
export function readAccess(ctx: StoreContext, type: RecordTypeDef): ReadAccess {
  const access = readAccessOrNull(ctx, type);
  if (!access) throw new ForbiddenError();
  return access;
}

/** records.md §6.6: the row, or null when no record of the type has the id. */
export async function get(
  ctx: StoreContext,
  typeId: string,
  id: string,
): Promise<RecordRow | null> {
  const type = typeOf(ctx, typeId);
  const access = readAccess(ctx, type);
  if (typeof id !== 'string' || !UUID.test(id)) return null;
  return ctx.db.read(async (tx) => {
    await readSettings(tx);
    const params: unknown[] = [type.id, id];
    const where = [
      'r.type_id = $1::uuid',
      'r.id = $2::uuid',
      'r.deleted_at is null',
      ofTenant(tx, params),
      ...access.conditions(params),
    ];
    const text = `select ${rowColumns(access.visible)} from ${tableOf(type)} r where ${where.join(' and ')}`;
    const [raw] = await tx.query<RawRow & Record<string, unknown>>(text, params);
    if (!raw) return null;
    // A stored computed field being recalculated shows the value computed from this row (4.7).
    const [row] = await overlayFilling(ctx, tx, type, [toRow(type, raw, access)]);
    return row ?? null;
  });
}

/**
 * permissions.md §5.1: the readable records of the type among `ids`, without hidden fields, in
 * the order in which their ids first occur. Ids that name nothing readable are skipped.
 */
export async function getMany(
  ctx: StoreContext,
  typeId: string,
  ids: string[],
): Promise<RecordRow[]> {
  const type = typeOf(ctx, typeId);
  const access = readAccessOrNull(ctx, type);
  if (!access) return [];
  if (!Array.isArray(ids) || ids.length > GET_MANY_IDS_MAX) {
    throw new ValidationError([{ path: 'ids', code: 'out_of_range' }]);
  }
  const wanted = [...new Set(ids.filter((id) => typeof id === 'string' && UUID.test(id)))];
  if (wanted.length === 0) return [];
  return ctx.db.read(async (tx) => {
    await readSettings(tx);
    const params: unknown[] = [type.id, JSON.stringify(wanted)];
    const where = [
      'r.type_id = $1::uuid',
      'r.id in (select jsonb_array_elements_text($2::jsonb)::uuid)',
      'r.deleted_at is null',
      ofTenant(tx, params),
      ...access.conditions(params),
    ];
    const text = `select ${rowColumns(access.visible)} from ${tableOf(type)} r where ${where.join(' and ')}`;
    const raw = await tx.query<RawRow & Record<string, unknown>>(text, params);
    const byId = new Map(raw.map((r) => [r.id, r]));
    const rows: RecordRow[] = [];
    for (const id of wanted) {
      const r = byId.get(id);
      if (r) rows.push(toRow(type, r, access));
    }
    // A stored computed field being recalculated shows the value computed from the row (4.7).
    return overlayFilling(ctx, tx, type, rows);
  });
}
