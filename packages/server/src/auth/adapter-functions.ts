// The database adapter of the client sign-in instance (finding F-01, docs/design/part-01.md
// sections 2.1 and 4.1). It sends no table SQL to schema `auth`: every call goes to one keyed
// `SECURITY DEFINER` function `platform_api.auth_<table>_<verb>` of migrations 0100 and 0107, named
// by `AUTH_KEYS` (./keys.ts). An operation picks the first `eq`/`in` condition on a key of the
// model, reads the rows of that key's values through the key's function, and applies the rest of
// the library's query in JavaScript: the other conditions (the operators and the uuid and case
// rules of `condition()` in ./adapter.ts), sort, offset, limit and the selected columns. A query
// with no such condition throws `AUTH_KEY_REQUIRED` before anything is sent: it fails closed.
// Writes go to the insert, update and delete functions by the row's key; a write of several rows
// first reads the keyed rows, then writes each.
//
// Paging: a list function is called page by page (`p_limit` 200, `p_offset`) until a page comes
// back short, and more than 200 values of an array key are sent in chunks of 200, so no row is
// cut off at 200.
//
// The sign-in methods (migration 0501, docs/design/part-05.md 3.2): `passkey` like the others;
// `twoFactor` is changed by its id without a read (no function reads it by id) and its atomic
// changes go to `auth_two_factor_increment`; `account` inserts only the three providers.
//
// The staff instance keeps the SQL adapter of ./adapter.ts (schema `staff`, role `erp_admin`).
import { type AuthDb, authDb, markUndone, type SqlRunner } from '@erp/db';
import { newId } from '@erp/db/id';
import type { BetterAuthOptions } from 'better-auth';
import {
  type AdapterFactory,
  createAdapterFactory,
  type DBAdapterDebugLogOption,
} from 'better-auth/adapters';
import { FIELD_COLUMNS, keyUuid, snakeCase, UUID_COLUMNS } from './adapter.ts';
import { type AuthKey, type AuthModelKeys, authModel, recordAuthCall } from './keys.ts';
import { closeInvitations, holdSeats, seatRuleOf } from './seats.ts';

type Clause = {
  field: string;
  value: unknown;
  operator: string;
  connector: 'AND' | 'OR';
  mode: 'sensitive' | 'insensitive';
};
/** A row as the functions return it: column names in snake case, timestamps as `Date`. */
type Row = Record<string, unknown>;
type Data = Record<string, unknown>;

/** The most rows a list function returns per call, and the most values of one array call. */
export const AUTH_PAGE = 200;

/** A query named no key of `AUTH_KEYS`: nothing was sent. */
export class AuthKeyRequiredError extends Error {
  readonly code = 'AUTH_KEY_REQUIRED';
  constructor(model: string, operation: string, fields: readonly string[] = []) {
    super(
      `AUTH_KEY_REQUIRED: ${operation} on "${model}" has no eq or in condition on a key` +
        ` (conditions on: ${fields.join(', ') || 'nothing'})`,
    );
    this.name = 'AuthKeyRequiredError';
  }
}

/** The model has no function for this write: nothing was sent. */
export class AuthWriteNotAllowedError extends Error {
  readonly code = 'AUTH_WRITE_NOT_ALLOWED';
  constructor(model: string, operation: string) {
    super(`AUTH_WRITE_NOT_ALLOWED: ${operation} on "${model}" has no keyed function`);
    this.name = 'AuthWriteNotAllowedError';
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const FUNCTION = /^auth_[a-z_]+$/;

const camelCase = (name: string): string => name.replace(/_([a-z0-9])/g, (_, c) => c.toUpperCase());

// Library fields whose column is not their snake case (`credentialID`): FIELD_COLUMNS of
// ./adapter.ts, shared with the SQL adapter of the staff instance.
const COLUMN_FIELDS: Readonly<Record<string, string>> = Object.fromEntries(
  Object.entries(FIELD_COLUMNS).map(([field, column]) => [column, field]),
);

/** The column of a library field: its snake case, or the mapping above. */
export const columnOf = (field: string): string =>
  Object.hasOwn(FIELD_COLUMNS, field) ? (FIELD_COLUMNS[field] as string) : snakeCase(field);

/** The library field of a column: its camel case, or the mapping above. */
const fieldOf = (column: string): string =>
  Object.hasOwn(COLUMN_FIELDS, column) ? (COLUMN_FIELDS[column] as string) : camelCase(column);

/** The providers an `account` row may name (`auth_account_insert` refuses any other). */
export const ACCOUNT_PROVIDERS: readonly string[] = ['credential', 'google', 'microsoft'];
const isUuidColumn = (column: string): boolean => UUID_COLUMNS.has(column);
const validFor = (column: string, value: unknown): boolean =>
  !isUuidColumn(column) || value === null || (typeof value === 'string' && UUID.test(value));

/** A `verification` id as stored: a uuid unchanged, a key the library derived as `keyUuid`. */
const verificationId = (value: unknown): unknown =>
  typeof value === 'string' && !UUID.test(value) ? keyUuid(value) : value;

/** The where clause, with derived `verification` ids compared as their uuids. */
function whereFor(model: string, where: Clause[] | undefined): Clause[] {
  if (!where) return [];
  if (model !== 'verification') return where;
  return where.map((c) =>
    columnOf(c.field) !== 'id'
      ? c
      : {
          ...c,
          value: Array.isArray(c.value) ? c.value.map(verificationId) : verificationId(c.value),
        },
  );
}

// ---------- the conditions, in JavaScript ----------

const isNull = (v: unknown): boolean => v === null || v === undefined;

/** The column's value as SQL text: what `col::text` (uuid) or the text column gives. */
function textOf(v: unknown): string {
  if (v instanceof Date) return v.toISOString();
  return String(v);
}

function timeOf(v: unknown): number {
  return v instanceof Date ? v.getTime() : new Date(v as string | number).getTime();
}

/** SQL `=` between a non-null column value and a non-null parameter. */
function same(column: string, a: unknown, b: unknown, insensitive: boolean): boolean {
  if (isUuidColumn(column)) return textOf(a).toLowerCase() === textOf(b).toLowerCase();
  if (insensitive) return textOf(a).toLowerCase() === textOf(b).toLowerCase();
  if (a instanceof Date || b instanceof Date) return timeOf(a) === timeOf(b);
  if (typeof a === typeof b) return a === b;
  return textOf(a) === textOf(b);
}

/** SQL ordering of two non-null values: negative, zero or positive. */
function compare(a: unknown, b: unknown): number {
  if (a instanceof Date || b instanceof Date) return timeOf(a) - timeOf(b);
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  if (typeof a === 'boolean' && typeof b === 'boolean') return Number(a) - Number(b);
  const x = textOf(a);
  const y = textOf(b);
  return x < y ? -1 : x > y ? 1 : 0;
}

/** `like`: the pattern's `%` around the literal text. */
function like(text: string, s: string, operator: string): boolean {
  if (operator === 'contains') return text.includes(s);
  if (operator === 'starts_with') return text.startsWith(s);
  return text.endsWith(s);
}

/** One condition on one row, as `condition()` of ./adapter.ts decides it in SQL. */
export function matches(row: Row, c: Clause): boolean {
  const column = columnOf(c.field);
  const v = row[column];
  const insensitive = c.mode === 'insensitive';
  switch (c.operator) {
    case 'in':
    case 'not_in': {
      const list = (Array.isArray(c.value) ? c.value : [c.value]).filter((x) =>
        validFor(column, x),
      );
      if (list.length === 0) return c.operator !== 'in';
      if (isNull(v)) return false;
      const found = list.some((x) => !isNull(x) && same(column, v, x, insensitive));
      if (c.operator === 'in') return found;
      // `v not in (…, null)` is null (not true) unless v equals one of them.
      return !found && !list.some(isNull);
    }
    case 'contains':
    case 'starts_with':
    case 'ends_with': {
      if (isNull(v)) return false;
      const text = isUuidColumn(column) ? textOf(v).toLowerCase() : textOf(v);
      const s = String(c.value);
      return insensitive
        ? like(text.toLowerCase(), s.toLowerCase(), c.operator)
        : like(text, s, c.operator);
    }
    case 'ne':
      if (c.value === null) return !isNull(v);
      if (!validFor(column, c.value)) return true;
      // `is distinct from`: a null column value differs from every value.
      if (isNull(v)) return true;
      return !same(column, v, c.value, insensitive);
    case 'lt':
    case 'lte':
    case 'gt':
    case 'gte': {
      if (isNull(c.value) || isNull(v)) return false;
      const d = compare(v, c.value);
      if (Number.isNaN(d)) return false;
      return c.operator === 'lt'
        ? d < 0
        : c.operator === 'lte'
          ? d <= 0
          : c.operator === 'gt'
            ? d > 0
            : d >= 0;
    }
    default:
      if (c.value === null) return isNull(v);
      if (!validFor(column, c.value)) return false;
      if (isNull(v)) return false;
      return same(column, v, c.value, insensitive);
  }
}

/** The AND of the clauses joined with AND, and the OR group as one more term (as `whereOf`). */
export function matchesAll(row: Row, where: Clause[]): boolean {
  const and = where.filter((c) => c.connector !== 'OR');
  const or = where.filter((c) => c.connector === 'OR');
  if (!and.every((c) => matches(row, c))) return false;
  return or.length === 0 || or.some((c) => matches(row, c));
}

/** `order by <field> asc|desc`: nulls last ascending and first descending, as PostgreSQL does. */
function sortRows(rows: Row[], sortBy: { field: string; direction: 'asc' | 'desc' }): Row[] {
  const column = columnOf(sortBy.field);
  const sign = sortBy.direction === 'desc' ? -1 : 1;
  return [...rows].sort((a, b) => {
    const x = a[column];
    const y = b[column];
    if (isNull(x) && isNull(y)) return 0;
    if (isNull(x)) return sign;
    if (isNull(y)) return -sign;
    return sign * compare(x, y);
  });
}

function rowOut(row: Row, select?: string[]): Data {
  const keep = select && select.length > 0 ? new Set(select.map(columnOf)) : null;
  const out: Data = {};
  for (const [k, v] of Object.entries(row)) {
    if (keep && !keep.has(k)) continue;
    out[fieldOf(k)] = v;
  }
  return out;
}

/**
 * The row's columns in snake case, without the undefined ones, for an insert or a patch. Sent as
 * the object itself, which the connection encodes once (`JSON_TYPES` of packages/db: a text would
 * be taken as the JSON text it is).
 */
function jsonOf(data: Data): Data {
  const out: Data = {};
  for (const [k, v] of Object.entries(data)) {
    if (v === undefined) continue;
    out[columnOf(k)] = v instanceof Date ? v.toISOString() : v;
  }
  return out;
}

// ---------- the calls ----------

function fnOf(name: string): string {
  if (!FUNCTION.test(name)) throw new Error(`auth functions: invalid function "${name}"`);
  return `platform_api.${name}`;
}

/** Calls a `setof jsonb` function; `casts` are the arguments' types, in order. */
async function callRows(
  sql: SqlRunner,
  fn: string,
  casts: string[],
  args: unknown[],
): Promise<Data[]> {
  const list = casts.map((t, i) => `$${i + 1}::${t}`).join(', ');
  const rows = await sql.query<{ r: unknown }>(`select r from ${fnOf(fn)}(${list}) as r`, args);
  return rows.map((x) => (typeof x.r === 'string' ? JSON.parse(x.r) : x.r) as Data);
}

/** Calls a function returning one value. */
async function callValue(
  sql: SqlRunner,
  fn: string,
  casts: string[],
  args: unknown[],
): Promise<unknown> {
  const list = casts.map((t, i) => `$${i + 1}::${t}`).join(', ');
  const [row] = await sql.query<{ v: unknown }>(`select ${fnOf(fn)}(${list}) as v`, args);
  return row?.v ?? null;
}

const chunks = <T>(list: T[], size: number): T[][] => {
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
};

/** The condition a query is keyed by: the first AND condition `eq`/`in` on a key with `rows`. */
interface Keyed {
  column: string;
  key: AuthKey & { rows: string };
  values: unknown[];
}

function pickKey(spec: AuthModelKeys, where: Clause[]): Keyed | null {
  for (const c of where) {
    if (c.connector === 'OR') continue;
    if (c.operator !== 'eq' && c.operator !== 'in') continue;
    const column = columnOf(c.field);
    const key = spec.keys[column];
    if (!key?.rows) continue;
    // Rows that come back without a column cannot answer a condition on it (a session read by
    // its user has no token, so `token <> x` would hold for every row): another key, or none.
    if (key.withheld && where.some((w) => key.withheld?.includes(columnOf(w.field)))) continue;
    // `eq null` asks for rows without a value, which no function serves: not a key condition.
    if (c.value === null || c.value === undefined) continue;
    const given = Array.isArray(c.value) ? c.value : [c.value];
    const values: unknown[] = [];
    const seen = new Set<string>();
    for (const value of given) {
      if (value === null || value === undefined) continue;
      if (key.uuid && !validFor(column, value)) continue;
      const forms = key.uuid
        ? [String(value).toLowerCase()]
        : c.mode === 'insensitive'
          ? [String(value), String(value).toLowerCase()]
          : [String(value)];
      for (const form of forms) {
        if (seen.has(form)) continue;
        seen.add(form);
        values.push(form);
      }
    }
    return { column, key: key as Keyed['key'], values };
  }
  return null;
}

export interface FunctionAdapterOptions {
  debugLogs?: DBAdapterDebugLogOption;
}

/** The adapter factory for `betterAuth({ database })` of the client instance. */
export function functionAdapter(db: AuthDb = authDb(), opts: FunctionAdapterOptions = {}) {
  let lazyOptions: BetterAuthOptions | null = null;

  const build = (sql: SqlRunner, inTransaction: boolean): AdapterFactory<BetterAuthOptions> =>
    createAdapterFactory({
      config: {
        adapterId: 'erp-auth-functions',
        adapterName: 'ERP keyed-function adapter',
        usePlural: false,
        debugLogs: opts.debugLogs ?? false,
        supportsNumericIds: false,
        supportsUUIDs: false,
        supportsJSON: false,
        supportsDates: true,
        supportsBooleans: true,
        // The session's `methods` (`text[]`, docs/design/part-05.md 3.1) go to the functions as a
        // JSON array, which `jsonb_populate_record` stores as an array (a JSON text would not).
        supportsArrays: true,
        customIdGenerator: () => newId(),
        transaction: inTransaction
          ? false
          : async (cb) =>
              db.transaction(async (tx) => cb(build(tx, true)(lazyOptions as BetterAuthOptions))),
      },
      adapter: ({ schema, getDefaultModelName }) => {
        /** The model's timestamp columns, from the library's schema and the `_at` names. */
        const dateColumns = (model: string): Set<string> => {
          const out = new Set<string>();
          let fields: Record<string, { type?: unknown; fieldName?: string }> = {};
          try {
            fields =
              (schema as Record<string, { fields: typeof fields }>)[getDefaultModelName(model)]
                ?.fields ?? {};
          } catch {
            fields = {};
          }
          for (const [name, attr] of Object.entries(fields)) {
            if (attr?.type === 'date') out.add(columnOf(attr.fieldName ?? name));
          }
          return out;
        };
        const typed = (model: string, rows: Data[]): Row[] => {
          const dates = dateColumns(model);
          return rows.map((raw) => {
            const row: Row = {};
            for (const [k, v] of Object.entries(raw)) {
              row[k] =
                typeof v === 'string' && (dates.has(k) || k.endsWith('_at')) ? new Date(v) : v;
            }
            return row;
          });
        };
        const specOf = (model: string, operation: string): AuthModelKeys => {
          const spec = authModel(model);
          if (!spec) throw new AuthKeyRequiredError(model, operation);
          return spec;
        };

        /** The rows holding the key's values, every page and every chunk. */
        const keyedRows = async (model: string, k: Keyed, where: Clause[]): Promise<Row[]> => {
          const { key } = k;
          const cast = key.uuid ? 'uuid' : 'text';
          const out: Data[] = [];
          if (key.array) {
            for (const part of chunks(k.values, AUTH_PAGE)) {
              out.push(...(await callRows(sql, key.rows, [`${cast}[]`], [part])));
            }
          } else {
            for (const value of k.values) {
              if (!key.paged) {
                out.push(...(await callRows(sql, key.rows, [cast], [value])));
                continue;
              }
              // auth_member_list narrows to one user when the query names one.
              const extra: { casts: string[]; args: unknown[] } =
                key.rows === 'auth_member_list'
                  ? { casts: ['uuid'], args: [memberUser(where)] }
                  : { casts: [], args: [] };
              for (let offset = 0; ; offset += AUTH_PAGE) {
                const page = await callRows(
                  sql,
                  key.rows,
                  [cast, ...extra.casts, 'int', 'int'],
                  [value, ...extra.args, AUTH_PAGE, offset],
                );
                out.push(...page);
                if (page.length < AUTH_PAGE) break;
              }
            }
          }
          // One row once, even when two values (an email and its lower case) found it.
          const seen = new Set<string>();
          const unique = out.filter((r) => {
            const id = String(r.id ?? r.token ?? JSON.stringify(r));
            if (seen.has(id)) return false;
            seen.add(id);
            return true;
          });
          return typed(model, unique);
        };

        /** The rows of the query: keyed, then every condition applied. Throws without a key. */
        const matching = async (model: string, where: Clause[], operation: string) => {
          const spec = specOf(model, operation);
          const keyed = pickKey(spec, where);
          if (!keyed) {
            throw new AuthKeyRequiredError(
              model,
              operation,
              where.map((c) => `${c.field} ${c.operator}`),
            );
          }
          recordAuthCall(model, operation, keyed.column);
          if (keyed.values.length === 0) return [];
          const rows = await keyedRows(model, keyed, where);
          return rows.filter((r) => matchesAll(r, where));
        };

        /** Writes the patch onto one row by the model's write key; the row after, or null. */
        const writeRow = async (
          model: string,
          operation: string,
          row: Row,
          patch: Data,
        ): Promise<Row | null> => {
          const writes = specOf(model, operation).writes;
          if (!writes?.update) throw new AuthWriteNotAllowedError(model, operation);
          const keyValue = row[writes.key];
          // A row read without its write key (a session read by its user) is never written.
          if (isNull(keyValue)) throw new AuthWriteNotAllowedError(model, operation);
          const keyCast = isUuidColumn(writes.key) ? 'uuid' : 'text';
          if (model === 'invitation') {
            // Changed only while the status is still the one read: a claim happens once.
            const n = await callValue(
              sql,
              writes.update,
              [keyCast, 'jsonb', 'text'],
              [keyValue, jsonOf(patch), row.status ?? null],
            );
            if (Number(n) === 0) return null;
            const after = await callRows(sql, 'auth_invitation_get', ['uuid'], [keyValue]);
            return typed(model, after)[0] ?? null;
          }
          const after = await callRows(
            sql,
            writes.update,
            [keyCast, 'jsonb'],
            [keyValue, jsonOf(patch)],
          );
          return typed(model, after)[0] ?? null;
        };

        /**
         * Deletes rows by the model's write key: the rows the functions returned as deleted, and
         * how many were deleted (a session deleted by its user comes back as a count only).
         */
        const deleteRows = async (
          model: string,
          operation: string,
          rows: Row[],
        ): Promise<{ rows: Row[]; count: number }> => {
          const writes = specOf(model, operation).writes;
          if (!writes?.delete) throw new AuthWriteNotAllowedError(model, operation);
          const gone: Data[] = [];
          if (model === 'session') {
            // A session read by its user has no token: deleted by user and session id.
            const byUser = new Map<string, string[]>();
            for (const r of rows) {
              if (!isNull(r.token)) {
                gone.push(...(await callRows(sql, writes.delete, ['text'], [r.token])));
                continue;
              }
              if (isNull(r.user_id) || isNull(r.id)) continue;
              const list = byUser.get(String(r.user_id)) ?? [];
              list.push(String(r.id));
              byUser.set(String(r.user_id), list);
            }
            let n = 0;
            for (const [userId, sessionIds] of byUser) {
              for (const part of chunks(sessionIds, AUTH_PAGE)) {
                n += Number(
                  (await callValue(
                    sql,
                    'auth_session_delete_by_user',
                    ['uuid', 'uuid[]'],
                    [userId, part],
                  )) ?? 0,
                );
              }
            }
            return { rows: typed(model, gone), count: gone.length + n };
          }
          const by = writes.deleteBy ?? writes.key;
          const values = [
            ...new Set(rows.map((r) => r[by]).filter((v) => !isNull(v))),
          ] as unknown[];
          if (model === 'verification') {
            for (const part of chunks(values, AUTH_PAGE)) {
              gone.push(...(await callRows(sql, writes.delete, ['uuid[]'], [part])));
            }
          } else {
            const cast = isUuidColumn(by) ? 'uuid' : 'text';
            for (const value of values) {
              gone.push(...(await callRows(sql, writes.delete, [cast], [value])));
            }
          }
          return { rows: typed(model, gone), count: gone.length };
        };

        /** The patch without undefined values. */
        const patchOf = (update: Data): Data =>
          Object.fromEntries(Object.entries(update).filter(([, v]) => v !== undefined));

        /**
         * The id of a `twoFactor` row a write names: the one AND `eq` on `id` with a uuid. No
         * function reads the table by id, so the write goes straight to the row's function, which
         * decides every further condition itself. Null when the query names no such id.
         */
        const twoFactorId = (where: Clause[]): string | null => {
          const ids = where.filter((c) => columnOf(c.field) === 'id');
          const [only] = ids;
          if (ids.length !== 1 || !only || only.connector === 'OR' || only.operator !== 'eq') {
            return null;
          }
          return typeof only.value === 'string' && UUID.test(only.value)
            ? only.value.toLowerCase()
            : null;
        };

        /**
         * `incrementOne` on `twoFactor` as one call of `auth_two_factor_increment`: the conditions
         * beside the id are those the function knows (`failed_verification_count >= n`,
         * `locked_until <= t`, `backup_codes = the value read`); any other is refused unsent.
         */
        const incrementTwoFactor = async (
          where: Clause[],
          increment: Record<string, number>,
          set: Data,
        ): Promise<Row | null> => {
          const id = twoFactorId(where);
          if (id === null) {
            throw new AuthKeyRequiredError(
              'twoFactor',
              'incrementOne',
              where.map((c) => `${c.field} ${c.operator}`),
            );
          }
          const when: Data = {};
          for (const c of where) {
            const column = columnOf(c.field);
            if (column === 'id') continue;
            const known =
              c.connector !== 'OR' &&
              !isNull(c.value) &&
              ((column === 'failed_verification_count' && c.operator === 'gte') ||
                (column === 'locked_until' && c.operator === 'lte') ||
                (column === 'backup_codes' && c.operator === 'eq'));
            if (!known) throw new AuthWriteNotAllowedError('twoFactor', 'incrementOne');
            const name = column === 'backup_codes' ? column : `${column}_${c.operator}`;
            when[name] = c.value instanceof Date ? c.value.toISOString() : c.value;
          }
          const by = jsonOf(increment);
          if (Object.keys(by).some((k) => k !== 'failed_verification_count')) {
            throw new AuthWriteNotAllowedError('twoFactor', 'incrementOne');
          }
          recordAuthCall('twoFactor', 'incrementOne', 'id');
          const after = await callRows(
            sql,
            'auth_two_factor_increment',
            ['uuid', 'jsonb', 'jsonb', 'jsonb'],
            [id, by, jsonOf(set), when],
          );
          return typed('twoFactor', after)[0] ?? null;
        };

        return {
          async create({ model, data }) {
            const writes = specOf(model, 'create').writes;
            if (!writes?.insert) throw new AuthWriteNotAllowedError(model, 'create');
            if (model === 'account' && !ACCOUNT_PROVIDERS.includes(String(data.providerId))) {
              throw new AuthWriteNotAllowedError(model, 'create');
            }
            recordAuthCall(model, 'create', writes.key);
            const row: Data =
              model === 'verification' && (data as Data).id !== undefined
                ? { ...(data as Data), id: verificationId((data as Data).id) }
                : (data as Data);
            const insert = (on: SqlRunner) =>
              callRows(on, writes.insert as string, ['jsonb'], [jsonOf(row)]);
            // A row that takes a seat: counted and written in one step (./seats.ts), in the
            // library's own transaction when it opened one.
            const rule = seatRuleOf(model, (data as Data).organizationId);
            const held = async (tx: SqlRunner) => {
              if (!rule) return insert(tx);
              await holdSeats(tx, rule);
              const rows = await insert(tx);
              await closeInvitations(tx, rule);
              return rows;
            };
            // Alone in its transaction the row is one write, as it is without a rule: when the connection is
            // lost before the commit nothing of it stands, and whoever asked may ask again.
            const alone = async () => {
              let committing = false;
              try {
                return await db.transaction(async (tx) => {
                  const rows = await held(tx);
                  committing = true;
                  return rows;
                });
              } catch (error) {
                if (!committing) markUndone(error);
                throw error;
              }
            };
            const [made] = await (rule && !inTransaction ? alone() : held(sql));
            return (made ? rowOut(typed(model, [made])[0] as Row) : null) as typeof data;
          },
          async findOne({ model, where, select }) {
            const rows = await matching(model, whereFor(model, where), 'findOne');
            return (rows[0] ? rowOut(rows[0], select) : null) as never;
          },
          async findMany({ model, where, limit, select, sortBy, offset }) {
            let rows = await matching(model, whereFor(model, where), 'findMany');
            if (sortBy) rows = sortRows(rows, sortBy);
            const from = typeof offset === 'number' && offset > 0 ? offset : 0;
            const to = typeof limit === 'number' ? from + Math.max(0, limit) : undefined;
            return rows.slice(from, to).map((r) => rowOut(r, select)) as never[];
          },
          async count({ model, where }) {
            const clauses = whereFor(model, where);
            // The members of one organization: counted by the function, no row read.
            const only = clauses.length === 1 ? clauses[0] : undefined;
            if (
              model === 'member' &&
              only &&
              only.connector !== 'OR' &&
              only.operator === 'eq' &&
              columnOf(only.field) === 'organization_id' &&
              typeof only.value === 'string' &&
              UUID.test(only.value)
            ) {
              recordAuthCall(model, 'count', 'organization_id');
              return Number(
                (await callValue(sql, 'auth_member_count', ['uuid'], [only.value])) ?? 0,
              );
            }
            return (await matching(model, clauses, 'count')).length;
          },
          async update({ model, where, update }) {
            if (where.length === 0) return null;
            const clauses = whereFor(model, where);
            const writes = specOf(model, 'update').writes;
            if (!writes?.update) throw new AuthWriteNotAllowedError(model, 'update');
            if (model === 'twoFactor') {
              const id = twoFactorId(clauses);
              if (id === null || clauses.length !== 1) {
                throw new AuthKeyRequiredError(
                  model,
                  'update',
                  clauses.map((c) => `${c.field} ${c.operator}`),
                );
              }
              recordAuthCall(model, 'update', 'id');
              const patch = patchOf(update as Data);
              if (Object.keys(patch).length === 0) return null;
              const after = await writeRow(model, 'update', { id }, patch);
              return (after ? rowOut(after) : null) as never;
            }
            const [target] = await matching(model, clauses, 'update');
            if (!target) return null;
            const patch = patchOf(update as Data);
            if (Object.keys(patch).length === 0) return rowOut(target) as never;
            const after = await writeRow(model, 'update', target, patch);
            return (after ? rowOut(after) : null) as never;
          },
          async updateMany({ model, where, update }) {
            const clauses = whereFor(model, where);
            const writes = specOf(model, 'updateMany').writes;
            if (!writes?.update) throw new AuthWriteNotAllowedError(model, 'updateMany');
            const patch = patchOf(update);
            const rows = await matching(model, clauses, 'updateMany');
            if (Object.keys(patch).length === 0) return 0;
            let n = 0;
            for (const row of rows) if (await writeRow(model, 'updateMany', row, patch)) n++;
            return n;
          },
          async delete({ model, where }) {
            const clauses = whereFor(model, where);
            const writes = specOf(model, 'delete').writes;
            if (!writes?.delete) throw new AuthWriteNotAllowedError(model, 'delete');
            await deleteRows(model, 'delete', await matching(model, clauses, 'delete'));
          },
          async deleteMany({ model, where }) {
            const clauses = whereFor(model, where);
            const writes = specOf(model, 'deleteMany').writes;
            if (!writes?.delete) throw new AuthWriteNotAllowedError(model, 'deleteMany');
            const rows = await matching(model, clauses, 'deleteMany');
            return (await deleteRows(model, 'deleteMany', rows)).count;
          },
          async consumeOne({ model, where }) {
            const clauses = whereFor(model, where);
            const writes = specOf(model, 'consumeOne').writes;
            if (!writes?.delete) throw new AuthWriteNotAllowedError(model, 'consumeOne');
            // The first row this caller deletes is its own: a racing caller gets nothing back.
            for (const row of await matching(model, clauses, 'consumeOne')) {
              // Only a row deleted by its own key comes back; a session read by its user has none.
              if (isNull(row[writes.key])) throw new AuthWriteNotAllowedError(model, 'consumeOne');
              const [gone] = (await deleteRows(model, 'consumeOne', [row])).rows;
              if (gone) return rowOut(gone) as never;
            }
            return null;
          },
          async incrementOne({ model, where, increment, set }) {
            const clauses = whereFor(model, where);
            const writes = specOf(model, 'incrementOne').writes;
            if (!writes?.update) throw new AuthWriteNotAllowedError(model, 'incrementOne');
            if (model === 'twoFactor') {
              const after = await incrementTwoFactor(clauses, increment, patchOf(set ?? {}));
              return (after ? rowOut(after) : null) as never;
            }
            // Only `invitation` changes atomically (its status is compared again by the function);
            // a counter increment would be a read and a write apart.
            if (Object.keys(increment).length > 0 || model !== 'invitation') {
              throw new AuthWriteNotAllowedError(model, 'incrementOne');
            }
            const [target] = await matching(model, clauses, 'incrementOne');
            if (!target) return null;
            const patch = patchOf(set ?? {});
            if (Object.keys(patch).length === 0) return rowOut(target) as never;
            const after = await writeRow(model, 'incrementOne', target, patch);
            return (after ? rowOut(after) : null) as never;
          },
        };
      },
    });

  return (options: BetterAuthOptions): ReturnType<AdapterFactory<BetterAuthOptions>> => {
    lazyOptions = options;
    return build(db, false)(options);
  };
}

/** The user an `auth_member_list` call narrows to: an AND `eq` on `userId` with a uuid. */
function memberUser(where: Clause[]): string | null {
  const c = where.find(
    (w) =>
      w.connector !== 'OR' &&
      w.operator === 'eq' &&
      columnOf(w.field) === 'user_id' &&
      typeof w.value === 'string' &&
      UUID.test(w.value),
  );
  return c ? (c.value as string).toLowerCase() : null;
}

/** Deletes one `verification` row by its id. */
export async function deleteVerification(db: SqlRunner, id: string): Promise<void> {
  recordAuthCall('verification', 'clearCode', 'id');
  await callRows(db, 'auth_verification_delete', ['uuid[]'], [[id]]);
}

/** How often one process deletes the expired `verification` rows (the library's own interval). */
export const SWEEP_SECONDS = 60;
let nextSweepAt = 0;

/**
 * Deletes every expired `verification` row through `auth_verification_delete_expired(null)`, at
 * most once a minute per process. The library's own clean-up asks for the rows by expiry alone,
 * which no key serves, so the client instance turns it off (`verification.disableCleanup`) and
 * the sign-in code routes call this instead. Returns the number of rows deleted (0 when skipped).
 */
export async function sweepExpiredVerifications(
  db: SqlRunner = authDb(),
  now = Date.now(),
): Promise<number> {
  if (now < nextSweepAt) return 0;
  nextSweepAt = now + SWEEP_SECONDS * 1000;
  recordAuthCall('verification', 'sweepExpired', 'expires_at');
  return Number((await callValue(db, 'auth_verification_delete_expired', ['text'], [null])) ?? 0);
}
