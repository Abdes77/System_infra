// The database adapter of the sign-in library: SQL text with parameters on the tables of one
// schema (`auth` here; the staff instance can use it with `staff`), through `authDb()` of
// @erp/db. Table and column names are the library's model and field names in snake case
// (docs/contracts/tenancy.md §1.3). Every id column is a uuid: a value that is not a UUID can
// match no row, so a malformed id from a request is "not found", never a database error. The one
// exception is a key the library derives itself for a `verification` row (a reservation, such as
// the lock taken when an unproven address first signs in by code): it is stored as `keyUuid(key)`.
import { createHash } from 'node:crypto';
import { type AuthDb, authDb, type SqlRunner } from '@erp/db';
import type { BetterAuthOptions } from 'better-auth';
import {
  type AdapterFactory,
  createAdapterFactory,
  type DBAdapterDebugLogOption,
} from 'better-auth/adapters';

type Clause = {
  field: string;
  value: unknown;
  operator: string;
  connector: 'AND' | 'OR';
  mode: 'sensitive' | 'insensitive';
};
type Data = Record<string, unknown>;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const UUID_COLUMNS = new Set([
  'id',
  'user_id',
  'organization_id',
  'inviter_id',
  'active_organization_id',
  'tenant_id',
  'support_staff_id',
  'handoff_id',
  'reference_id',
]);
const IDENT = /^[a-z][a-z0-9_]*$/;

export const snakeCase = (name: string): string =>
  name.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`);
const camelCase = (name: string): string => name.replace(/_([a-z0-9])/g, (_, c) => c.toUpperCase());

/**
 * Library fields whose column is not their snake case: the passkey plugin's `credentialID` would
 * be `credential_i_d` (docs/research/sign-in-methods.md, "Fields"); its column is `credential_id`.
 * Both directions are mapped here, because the library's output transform reads each field under
 * its own name (the plugin's `schema` option alone is not enough).
 */
export const FIELD_COLUMNS: Readonly<Record<string, string>> = { credentialID: 'credential_id' };
const COLUMN_FIELDS: Readonly<Record<string, string>> = Object.fromEntries(
  Object.entries(FIELD_COLUMNS).map(([field, column]) => [column, field]),
);

/** The column of a library field (or model): its snake case, or the mapping above. */
const columnName = (name: string): string =>
  Object.hasOwn(FIELD_COLUMNS, name) ? (FIELD_COLUMNS[name] as string) : snakeCase(name);

/** The library field of a column: its camel case, or the mapping above. */
const fieldName = (column: string): string =>
  Object.hasOwn(COLUMN_FIELDS, column) ? (COLUMN_FIELDS[column] as string) : camelCase(column);

function ident(name: string): string {
  const snake = columnName(name);
  if (!IDENT.test(snake)) throw new Error(`auth adapter: invalid name "${name}"`);
  return `"${snake}"`;
}

const likeEscape = (s: string): string => s.replace(/[\\%_]/g, (c) => `\\${c}`);
const isUuidColumn = (field: string): boolean => UUID_COLUMNS.has(columnName(field));
const validFor = (field: string, value: unknown): boolean =>
  !isUuidColumn(field) || value === null || (typeof value === 'string' && UUID.test(value));

/**
 * The uuid a non-uuid `verification` id is stored under: a version 8 uuid made of the first 16
 * bytes of the SHA-256 of the key. The same key always gives the same uuid, so a second
 * reservation of a key still collides on the primary key, as the library expects; ids from
 * `newId()` are version 7 and never equal one of these.
 */
export function keyUuid(key: string): string {
  const bytes = createHash('sha256').update(key).digest().subarray(0, 16);
  bytes[6] = ((bytes[6] as number) & 0x0f) | 0x80;
  bytes[8] = ((bytes[8] as number) & 0x3f) | 0x80;
  const hex = bytes.toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/** A `verification` id as stored: a uuid unchanged, a key the library derived as `keyUuid`. */
const verificationId = (value: unknown): unknown =>
  typeof value === 'string' && !UUID.test(value) ? keyUuid(value) : value;

/** The data of a row to insert, with a derived `verification` id stored as its uuid. */
function dataFor(model: string, data: Data): Data {
  if (model !== 'verification' || data.id === undefined) return data;
  return { ...data, id: verificationId(data.id) };
}

/** The where clause, with derived `verification` ids compared as their uuids. */
function whereFor(model: string, where: Clause[] | undefined): Clause[] | undefined {
  if (model !== 'verification' || !where) return where;
  return where.map((c) =>
    c.field !== 'id'
      ? c
      : {
          ...c,
          value: Array.isArray(c.value) ? c.value.map(verificationId) : verificationId(c.value),
        },
  );
}

/** Builds one SQL statement's parameters; `$n` placeholders in order. */
class Params {
  readonly values: unknown[] = [];
  add(value: unknown): string {
    this.values.push(value);
    return `$${this.values.length}`;
  }
}

function condition(c: Clause, p: Params): string {
  const col = ident(c.field);
  const text = isUuidColumn(c.field) ? `${col}::text` : col;
  const insensitive = c.mode === 'insensitive';
  const str = (v: unknown) => (insensitive ? `lower(${p.add(v)})` : p.add(v));
  const left = insensitive ? `lower(${text})` : col;
  switch (c.operator) {
    case 'in':
    case 'not_in': {
      const list = (Array.isArray(c.value) ? c.value : [c.value]).filter((v) =>
        validFor(c.field, v),
      );
      if (list.length === 0) return c.operator === 'in' ? 'false' : 'true';
      const inner = list.map((v) => str(v)).join(', ');
      return c.operator === 'in' ? `${left} in (${inner})` : `${left} not in (${inner})`;
    }
    case 'contains':
    case 'starts_with':
    case 'ends_with': {
      const s = likeEscape(String(c.value));
      const pattern =
        c.operator === 'contains' ? `%${s}%` : c.operator === 'starts_with' ? `${s}%` : `%${s}`;
      return `${text} ${insensitive ? 'ilike' : 'like'} ${p.add(pattern)}`;
    }
    case 'ne':
      if (c.value === null) return `${col} is not null`;
      if (!validFor(c.field, c.value)) return 'true';
      return `${left} is distinct from ${str(c.value)}`;
    case 'lt':
    case 'lte':
    case 'gt':
    case 'gte': {
      if (c.value === null || c.value === undefined) return 'false';
      const op = { lt: '<', lte: '<=', gt: '>', gte: '>=' }[c.operator];
      return `${col} ${op} ${p.add(c.value)}`;
    }
    default:
      if (c.value === null) return `${col} is null`;
      if (!validFor(c.field, c.value)) return 'false';
      return `${left} = ${str(c.value)}`;
  }
}

/** AND of the clauses joined with AND, and the OR group as one more term (as the library's own adapters do). */
function whereOf(where: Clause[] | undefined, p: Params): string {
  if (!where || where.length === 0) return 'true';
  const and = where.filter((c) => c.connector !== 'OR').map((c) => condition(c, p));
  const or = where.filter((c) => c.connector === 'OR').map((c) => condition(c, p));
  if (or.length > 0) and.push(`(${or.join(' or ')})`);
  return and.join(' and ');
}

const columnsOf = (select: string[] | undefined): string =>
  select && select.length > 0 ? select.map(ident).join(', ') : '*';

function rowOut(row: Data): Data {
  const out: Data = {};
  for (const [k, v] of Object.entries(row)) out[fieldName(k)] = v;
  return out;
}

export interface AuthAdapterOptions {
  /** The schema of the tables: `auth` for the client instance. */
  schema: string;
  /** Default: `authDb()` of the process role. */
  db?: AuthDb;
  debugLogs?: DBAdapterDebugLogOption;
  /**
   * The `session` table has `support_staff_id` (the client instance): an update never moves the
   * expiry of a support session later, so the library's session refresh cannot extend it.
   */
  supportSessions?: boolean;
}

/** The adapter factory for `betterAuth({ database })`. */
export function authAdapter(opts: AuthAdapterOptions) {
  if (!IDENT.test(opts.schema)) throw new Error(`auth adapter: invalid schema "${opts.schema}"`);
  const db = opts.db ?? authDb();
  let lazyOptions: BetterAuthOptions | null = null;

  const build = (sql: SqlRunner, inTransaction: boolean): AdapterFactory<BetterAuthOptions> =>
    createAdapterFactory({
      config: {
        adapterId: 'erp-sql',
        adapterName: 'ERP SQL adapter',
        usePlural: false,
        debugLogs: opts.debugLogs ?? false,
        supportsNumericIds: false,
        supportsUUIDs: false,
        supportsJSON: false,
        supportsDates: true,
        supportsBooleans: true,
        supportsArrays: false,
        transaction: inTransaction
          ? false
          : async (cb) =>
              db.transaction(async (tx) => cb(build(tx, true)(lazyOptions as BetterAuthOptions))),
      },
      adapter: ({ getModelName }) => {
        const table = (model: string) => `"${opts.schema}".${ident(getModelName(model))}`;
        const run = async (text: string, p: Params): Promise<Data[]> =>
          (await sql.query(text, p.values)).map(rowOut);
        const setList = (model: string, update: Data, p: Params): string =>
          Object.entries(update)
            .filter(([, v]) => v !== undefined)
            .map(([k, v]) => {
              const col = ident(k);
              if (opts.supportSessions && model === 'session' && col === '"expires_at"') {
                // A support session keeps the expiry it was created with, or an earlier one.
                const value = p.add(v);
                return `${col} = case when "support_staff_id" is null then ${value}::timestamptz
                                      else least(${col}, ${value}::timestamptz) end`;
              }
              return `${col} = ${p.add(v)}`;
            })
            .join(', ');
        // One row of the where clause, locked, by id: the single-row operations act on it.
        const oneId = (model: string, where: Clause[], p: Params, lock = '') =>
          `(select "id" from ${table(model)} where ${whereOf(whereFor(model, where), p)} limit 1${lock})`;

        return {
          async create({ model, data, select }) {
            const p = new Params();
            const entries = Object.entries(dataFor(model, data as Data)).filter(
              ([, v]) => v !== undefined,
            );
            const cols = entries.map(([k]) => ident(k)).join(', ');
            const vals = entries.map(([, v]) => p.add(v)).join(', ');
            const rows = await run(
              `insert into ${table(model)} (${cols}) values (${vals}) returning ${columnsOf(select)}`,
              p,
            );
            return rows[0] as typeof data;
          },
          async findOne({ model, where, select }) {
            const p = new Params();
            const rows = await run(
              `select ${columnsOf(select)} from ${table(model)} where ${whereOf(whereFor(model, where), p)} limit 1`,
              p,
            );
            return (rows[0] ?? null) as never;
          },
          async findMany({ model, where, limit, select, sortBy, offset }) {
            const p = new Params();
            let text = `select ${columnsOf(select)} from ${table(model)} where ${whereOf(whereFor(model, where), p)}`;
            if (sortBy) {
              text += ` order by ${ident(sortBy.field)} ${sortBy.direction === 'desc' ? 'desc' : 'asc'}`;
            }
            if (typeof limit === 'number') text += ` limit ${p.add(limit)}`;
            if (typeof offset === 'number' && offset > 0) text += ` offset ${p.add(offset)}`;
            return (await run(text, p)) as never[];
          },
          async count({ model, where }) {
            const p = new Params();
            const rows = await run(
              `select count(*)::int as n from ${table(model)} where ${whereOf(whereFor(model, where), p)}`,
              p,
            );
            return Number(rows[0]?.n ?? 0);
          },
          async update({ model, where, update }) {
            if (where.length === 0) return null;
            const p = new Params();
            const set = setList(model, update as Data, p);
            if (!set) {
              const rows = await run(
                `select * from ${table(model)} where ${whereOf(whereFor(model, where), p)} limit 1`,
                p,
              );
              return (rows[0] ?? null) as never;
            }
            const rows = await run(
              `update ${table(model)} set ${set} where "id" = ${oneId(model, where, p)} returning *`,
              p,
            );
            return (rows[0] ?? null) as never;
          },
          async updateMany({ model, where, update }) {
            const p = new Params();
            const set = setList(model, update, p);
            if (!set) return 0;
            const rows = await run(
              `update ${table(model)} set ${set} where ${whereOf(whereFor(model, where), p)} returning 1 as n`,
              p,
            );
            return rows.length;
          },
          async delete({ model, where }) {
            const p = new Params();
            await run(`delete from ${table(model)} where ${whereOf(whereFor(model, where), p)}`, p);
          },
          async deleteMany({ model, where }) {
            const p = new Params();
            const rows = await run(
              `delete from ${table(model)} where ${whereOf(whereFor(model, where), p)} returning 1 as n`,
              p,
            );
            return rows.length;
          },
          async consumeOne({ model, where }) {
            const p = new Params();
            const rows = await run(
              `delete from ${table(model)}
                where "id" = ${oneId(model, where, p, ' for update skip locked')} returning *`,
              p,
            );
            return (rows[0] ?? null) as never;
          },
          async incrementOne({ model, where, increment, set }) {
            const p = new Params();
            const parts = Object.entries(increment).map(
              ([k, delta]) => `${ident(k)} = coalesce(${ident(k)}, 0) + ${p.add(delta)}`,
            );
            const assign = setList(model, set ?? {}, p);
            if (assign) parts.push(assign);
            const target = oneId(model, where, p, ' for update');
            const rows = await run(
              `update ${table(model)} set ${parts.join(', ')}
                where "id" = ${target} and ${whereOf(whereFor(model, where), p)} returning *`,
              p,
            );
            return (rows[0] ?? null) as never;
          },
        };
      },
    });

  return (options: BetterAuthOptions): ReturnType<AdapterFactory<BetterAuthOptions>> => {
    lazyOptions = options;
    return build(db, false)(options);
  };
}
