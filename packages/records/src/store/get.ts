// The read side shared by every query of the store, and `get` (docs/contracts/records.md §6.1,
// §6.6, §6.10). Field SQL comes from `fieldSql` only; every read runs inside `db.read`.
import type { Actor, TenantDb, TenantReadTx } from '@erp/db';
import {
  type AccessPolicy,
  FIELD_TYPES,
  type FieldResolver,
  type FieldSql,
  NotFoundError,
  type RecordRow,
  type RecordTypeDef,
  type SchemaView,
  type Values,
} from '../contract.ts';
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
export function toRow(type: RecordTypeDef, raw: RawRow, access: ReadAccess): RecordRow {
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
 * Where the access policy meets a read: every query of the store asks this once per type and
 * uses all three members. `systemPolicy()` and any policy that reads the type without condition
 * or hidden fields are applied here. Restricting policies (a read condition, hidden fields, no
 * read at all) are applied by step S022 in this function; until then the store refuses them
 * instead of reading more than they allow.
 */
export interface ReadAccess {
  /** The fields a filter or a sort may use: unknown and hidden ones are `unknown_field`. */
  resolve: FieldResolver;
  /** SQL conditions over `r` for the rows the caller may read; pushes their parameters. */
  conditions(params: unknown[]): string[];
  /** The values the caller may see: fields of the type that are not hidden. */
  values(values: Values): Values;
}
export function readAccess(ctx: StoreContext, type: RecordTypeDef): ReadAccess {
  const rule = ctx.policy.types[type.id] ?? ctx.policy.all;
  const unrestricted =
    rule !== undefined &&
    rule.read.allow === true &&
    rule.read.when === undefined &&
    rule.hidden.length === 0;
  if (!unrestricted) {
    throw new Error('@erp/records: restricting read policies are applied from step S022');
  }
  const fieldIds = new Set(type.fields.map((f) => f.id));
  return {
    resolve: (ref) => fieldSql(type, ref),
    conditions: () => [],
    values: (values) =>
      Object.fromEntries(Object.entries(values).filter(([id]) => fieldIds.has(id))),
  };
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
