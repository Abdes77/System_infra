// The read side shared by every query of the store, `get` and `getMany` (docs/contracts/records.md
// §6.1, §6.6, §6.10; docs/contracts/permissions.md §3, §5.1). Field SQL comes from `fieldSql`
// only; every read runs inside `db.read`; the access policy attaches in `readAccess` only.
import {
  type Actor,
  ForbiddenError,
  type TenantDb,
  type TenantReadTx,
  ValidationError,
} from '@erp/db';
import {
  type AccessPolicy,
  ExprError,
  FIELD_TYPES,
  type FieldResolver,
  type FieldSql,
  GET_MANY_IDS_MAX,
  NotFoundError,
  type RecordRow,
  type RecordTypeDef,
  type SchemaView,
  type Scope,
  type Values,
} from '../contract.ts';
import { parseExpr } from '../expr/schema.ts';
import { compileExpr } from '../sql/compile.ts';
import { fieldSql } from '../sql/field-sql.ts';

/** What every query of one store works with. */
export interface StoreContext {
  db: TenantDb;
  schema: SchemaView;
  policy: AccessPolicy;
  actor: Actor;
  now: () => Date;
}

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const IDENT = /^[a-z][a-z0-9_]{0,62}$/;

/** The type of `typeId` in the schema of the store; `NotFoundError` otherwise (§6.1). */
export function typeOf(ctx: StoreContext, typeId: unknown): RecordTypeDef {
  const type =
    typeof typeId === 'string' ? ctx.schema.types.find((t) => t.id === typeId) : undefined;
  if (!type) throw new NotFoundError('unknown record type');
  return type;
}

/** The table of a type, for SQL text (§1.1, §1.5). */
export function tableOf(type: RecordTypeDef): string {
  if (type.storage === 'json') return 'tenant.records';
  if (!type.table || !IDENT.test(type.table)) {
    throw new Error(`record type ${type.key} names no valid table`);
  }
  return `tenant."${type.table}"`;
}

/** A `timestamptz` as the stored date-time form of §2.1: UTC, milliseconds, `Z`. */
const utcText = (sql: string) =>
  `to_char(${sql} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`;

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
  if (type.storage === 'json') return 'r.data';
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

/** The select list of a `RecordRow` over the row alias `r`. */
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
 */
export async function readSettings(
  tx: TenantReadTx,
  opts: { hashGroups?: boolean } = {},
): Promise<void> {
  const settings = [`set_config('jit', 'off', true)`];
  if (opts.hashGroups) settings.push(`set_config('enable_sort', 'off', true)`);
  await tx.query(`select ${settings.join(', ')}`);
}

/** Runs one select of rows inside `db.read`. */
export async function selectRows(ctx: StoreContext, text: string, params: unknown[]) {
  return ctx.db.read(async (tx) => {
    await readSettings(tx);
    return tx.query<RawRow & Record<string, unknown>>(text, params);
  });
}

/**
 * Where the access policy meets a read (docs/contracts/permissions.md §3): every query of the
 * store asks this once per type, before it validates anything of the query, and uses all three
 * members. `P` is the policy of the type, `H` the custom fields of the type it hides.
 */
export interface ReadAccess {
  /** The fields a filter, a sort, a group or a measure may use: unknown and hidden ones are `unknown_field`. */
  resolve: FieldResolver;
  /** SQL conditions over `r` for the rows the caller may read (§3.2); pushes their parameters. */
  conditions(params: unknown[]): string[];
  /** The values the caller may see: fields of the type that are not hidden (§3.4). */
  values(values: Values): Values;
}

/**
 * The read access of the store's policy to a type, or null when the type is not readable
 * (§3.1): no policy, `read.allow` not `true`, or a read condition that does not compile.
 */
export function readAccessOrNull(ctx: StoreContext, type: RecordTypeDef): ReadAccess | null {
  const rule = ctx.policy.types[type.id] ?? ctx.policy.all;
  if (!rule || rule.read?.allow !== true) return null;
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
  let condition: ((params: unknown[]) => string[]) | null = null;
  if (rule.read.when !== undefined) {
    const when = rule.read.when;
    const compile = (firstParam: number) => {
      const scope: Scope = { user: { id: ctx.actor.userId }, now: ctx.now().toISOString() };
      return compileExpr(parseExpr(when), (ref) => fieldSql(type, ref), scope, { firstParam });
    };
    try {
      compile(1);
    } catch (e) {
      // A condition that does not compile never allows (§1.6, §2.6).
      if (e instanceof ExprError) return null;
      throw e;
    }
    condition = (params) => {
      const compiled = compile(params.length + 1);
      params.push(...compiled.params);
      return [`(${compiled.sql})`];
    };
  }

  const shown = new Set([...fieldIds].filter((id) => !hidden.has(id)));
  return {
    resolve: (ref) => fieldSql(visible, ref),
    conditions: (params) => (condition ? condition(params) : []),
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
  const params: unknown[] = [type.id, id];
  const where = [
    'r.type_id = $1::uuid',
    'r.id = $2::uuid',
    'r.deleted_at is null',
    ...access.conditions(params),
  ];
  const text = `select ${rowColumns(type)} from ${tableOf(type)} r where ${where.join(' and ')}`;
  const [raw] = await selectRows(ctx, text, params);
  return raw ? toRow(type, raw, access) : null;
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
  const params: unknown[] = [type.id, JSON.stringify(wanted)];
  const where = [
    'r.type_id = $1::uuid',
    'r.id in (select jsonb_array_elements_text($2::jsonb)::uuid)',
    'r.deleted_at is null',
    ...access.conditions(params),
  ];
  const text = `select ${rowColumns(type)} from ${tableOf(type)} r where ${where.join(' and ')}`;
  const raw = await selectRows(ctx, text, params);
  const byId = new Map(raw.map((r) => [r.id, r]));
  const rows: RecordRow[] = [];
  for (const id of wanted) {
    const r = byId.get(id);
    if (r) rows.push(toRow(type, r, access));
  }
  return rows;
}
