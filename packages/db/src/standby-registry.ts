// The standbys of the registry (track TS7C, docs/design/part-31.md 2.13 and 3.2): the rows of
// `platform.database_standbys` and the sealed connection URLs of `platform.standby_credentials`.
// Owner code: `sql` is always a migrator connection of the platform database (the migrator owns both
// tables; erp_admin only reads the first, erp_client neither). Not exported from the package entry;
// the standby commands (tools/standby) import it by path. The sealing and its rules are those of the
// registry's own credentials (seal.ts; `setCredential` and `resealCredentials` of
// tools/db/databases.mjs) under the standby's own additional data.
// No message thrown here holds a URL, a password, a sealed value or a key: ids and role names only.
import type postgres from 'postgres';
import { DbEnvError } from './env.ts';
import {
  credentialAad,
  openSecret,
  type RingKey,
  sealSecret,
  standbyCredentialAad,
} from './seal.ts';

/** A connection or a transaction of the migrator on the platform database. */
type Queryable = Pick<postgres.ISql<Record<string, never>>, 'unsafe'>;

export type StandbyHost = 'neon' | 'postgres' | 'local';
export type StandbyState =
  | 'preparing'
  | 'copying'
  | 'streaming'
  | 'disabled'
  | 'switched'
  | 'retired';

/** One row of `platform.database_standbys`; `id` is a registry id, or `platform`. */
export interface StandbyRow {
  id: string;
  host: StandbyHost;
  region: string;
  state: StandbyState;
  providerRef: Record<string, unknown>;
  lagSeconds: number | null;
  checkedAt: Date | null;
  error: string | null;
  createdAt: Date;
  updatedAt: Date;
}

/** A refusal with a fixed sentence that names ids and roles only. */
export class StandbyRegistryError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'StandbyRegistryError';
  }
}

/** The two tables of sealed URLs, what a message calls them and the additional data of their rows. */
const TABLES = {
  database_credentials: { word: 'registry', aad: credentialAad },
  standby_credentials: { word: 'standby', aad: standbyCredentialAad },
} as const;
export type CredentialTable = keyof typeof TABLES;

const NO_KEYS = 'DATABASE_SECRET_KEYS is not set';

/** Every standby row, retired ones included, by id. */
export async function listStandbyRows(sql: Queryable): Promise<StandbyRow[]> {
  const rows = await sql.unsafe<StandbyRow[]>(
    `select database_id as id, host, region, state, provider_ref as "providerRef",
            lag_seconds as "lagSeconds", checked_at as "checkedAt", error,
            created_at as "createdAt", updated_at as "updatedAt"
       from platform.database_standbys
      order by database_id`,
  );
  return rows.map((r) => ({ ...r }));
}

export interface SaveStandby {
  id: string;
  host: StandbyHost;
  region: string;
  /** Left out: a new row is `preparing`, an existing one keeps its state. */
  state?: StandbyState;
  /** Left out: a new row has `{}`, an existing one keeps its own. */
  providerRef?: Record<string, unknown>;
  /** Left out: an existing row keeps its error; `null` clears it. */
  error?: string | null;
}

/** Inserts or updates the row of one standby and sets `updated_at`. */
export async function saveStandby(sql: Queryable, standby: SaveStandby): Promise<void> {
  const { id, host, region, state, providerRef, error } = standby;
  await sql.unsafe(
    `insert into platform.database_standbys as s
            (database_id, host, region, state, provider_ref, error)
     values ($1, $2, $3, coalesce($4::text, 'preparing'), coalesce($5::jsonb, '{}'), $6::text)
     on conflict (database_id) do update
        set host = excluded.host, region = excluded.region,
            state = coalesce($4::text, s.state),
            provider_ref = coalesce($5::jsonb, s.provider_ref),
            error = case when $7::boolean then $6::text else s.error end,
            updated_at = now()`,
    [
      id,
      host,
      region,
      state ?? null,
      (providerRef ?? null) as postgres.JSONValue,
      error ?? null,
      error !== undefined,
    ],
  );
}

/** What a check of a standby found; `state: null` keeps the state (a side that did not answer). */
export interface StandbyStatusRow {
  id: string;
  state: 'copying' | 'streaming' | 'disabled' | null;
  lagSeconds: number | null;
  error: string | null;
}

/**
 * Writes what the watcher found, one statement for all standbys. It adds no row and leaves one that
 * says `preparing`, `switched` or `retired` as it is: those states are decided by a command, and a
 * watcher that still holds the list of before must not undo them. Returns the ids it wrote.
 */
export async function recordStandbyStatus(
  sql: Queryable,
  rows: readonly StandbyStatusRow[],
): Promise<string[]> {
  if (rows.length === 0) return [];
  const written = await sql.unsafe(
    `update platform.database_standbys s
        set state = coalesce(r.state, s.state), lag_seconds = r."lagSeconds", error = r.error,
            checked_at = now(), updated_at = now()
       from jsonb_to_recordset($1::text::jsonb)
              as r(id text, state text, "lagSeconds" int, error text)
      where s.database_id = r.id and s.state in ('copying', 'streaming', 'disabled')
     returning s.database_id as id`,
    [JSON.stringify(rows)],
  );
  return written.map((r) => String(r.id));
}

/**
 * Retires the standby of `id` in one transaction that holds its row: `work(state)` first (what is
 * left of the copy on the primary; its refusal changes nothing here), then its sealed credentials are
 * deleted and the row says `retired`. `provider_ref` stays: it names the database at its host.
 * Returns the state before and how many credentials there were.
 */
export async function retireStandby(
  sql: postgres.Sql,
  id: string,
  work: (state: StandbyState) => Promise<void>,
): Promise<{ was: StandbyState; credentials: number }> {
  return (await sql.begin(async (tx) => {
    const [row] = await tx.unsafe<{ state: StandbyState }[]>(
      `select state from platform.database_standbys where database_id = $1 for update`,
      [id],
    );
    if (!row) throw new StandbyRegistryError(`database ${id} has no standby in the registry`);
    await work(row.state);
    const gone = await tx.unsafe(
      `delete from platform.standby_credentials where database_id = $1`,
      [id],
    );
    await tx.unsafe(
      `update platform.database_standbys
          set state = 'retired', lag_seconds = null, error = null, updated_at = now()
        where database_id = $1 and state <> 'retired'`,
      [id],
    );
    return { was: row.state, credentials: gone.count };
  })) as { was: StandbyState; credentials: number };
}

/**
 * Seals `url` (already checked by the caller) under the first key and stores it for `(id, role)`.
 * Returns the key id used. The standby must have its row.
 */
export async function setStandbyCredential(
  sql: Queryable,
  { id, role }: { id: string; role: string },
  url: string,
  keys: readonly RingKey[],
): Promise<string> {
  const first = keys[0];
  if (!first) throw new StandbyRegistryError(NO_KEYS);
  const [row] = await sql.unsafe(
    `select database_id from platform.database_standbys where database_id = $1`,
    [id],
  );
  if (!row) throw new StandbyRegistryError(`database ${id} has no standby in the registry`);
  await sql.unsafe(
    `insert into platform.standby_credentials (database_id, role, sealed, key_id)
     values ($1, $2, $3, $4)
     on conflict (database_id, role)
     do update set sealed = excluded.sealed, key_id = excluded.key_id, updated_at = now()`,
    [id, role, sealSecret(url, standbyCredentialAad(id, role), keys), first.kid],
  );
  return first.kid;
}

/** The URL of one sealed value of `table`; the refusal names id and role. */
function openRow(
  table: CredentialTable,
  id: string,
  role: string,
  sealed: string,
  keys: readonly RingKey[],
): string {
  const { word, aad } = TABLES[table];
  const what = `the ${word} credential of ${id} for role ${role}`;
  if (keys.length === 0) throw new StandbyRegistryError(`${NO_KEYS}, so ${what} cannot be opened`);
  try {
    return openSecret(sealed, aad(id, role), keys);
  } catch {
    throw new StandbyRegistryError(`${what} does not open with the keys`);
  }
}

/** The opened URL of the standby of `id` for `role`. */
export async function openStandbyCredential(
  sql: Queryable,
  { id, role }: { id: string; role: string },
  keys: readonly RingKey[],
): Promise<string> {
  const url = (await openCredentials(sql, id, keys, 'standby_credentials', [role])).get(role);
  if (url === undefined) {
    throw new StandbyRegistryError(`the standby credential of ${id} for role ${role} is missing`);
  }
  return url;
}

/**
 * The opened URLs of `id` in `table` by role: every role it has, or those of `roles` it has. One
 * that does not open is an error naming id and role. `keys` is the key ring or a function that reads
 * it, called only when there is a value to open.
 */
export async function openCredentials(
  sql: Queryable,
  id: string,
  keys: readonly RingKey[] | (() => readonly RingKey[]),
  table: CredentialTable,
  roles?: readonly string[],
): Promise<Map<string, string>> {
  if (!Object.hasOwn(TABLES, table)) throw new TypeError('not a table of sealed credentials');
  const rows = await sql.unsafe(
    `select role, sealed from platform.${table} where database_id = $1 order by role`,
    [id],
  );
  const wanted = rows.filter((r) => roles === undefined || roles.includes(String(r.role)));
  const out = new Map<string, string>();
  if (wanted.length === 0) return out;
  const ring = typeof keys === 'function' ? keyRing(keys) : keys;
  for (const r of wanted) {
    out.set(String(r.role), openRow(table, id, String(r.role), String(r.sealed), ring));
  }
  return out;
}

/** The key ring of `read`; a malformed variable is a refusal like a missing one. */
function keyRing(read: () => readonly RingKey[]): readonly RingKey[] {
  try {
    return read();
  } catch (e) {
    // The message names the variable and the entry number only (seal.ts, `parseKeyRing`).
    if (e instanceof DbEnvError) throw new StandbyRegistryError(e.message);
    throw e;
  }
}

/** What a reseal did, as `resealCredentials` of tools/db/databases.mjs reports it. */
export interface ResealResult {
  first: string;
  /** Rows sealed again, counted by the key they were sealed with before. */
  changed: Record<string, number>;
  unchanged: number;
}

/**
 * Seals every standby credential that is not under the first key again under it, in one
 * transaction: a value that opens with no key of the list stops the run with nothing changed.
 */
export async function resealStandbyCredentials(
  sql: postgres.Sql,
  keys: readonly RingKey[],
): Promise<ResealResult> {
  const first = keys[0];
  if (!first) throw new StandbyRegistryError(NO_KEYS);
  const result: ResealResult = { first: first.kid, changed: {}, unchanged: 0 };
  await sql.begin(async (tx) => {
    const rows = await tx.unsafe(
      `select database_id, role, sealed, key_id from platform.standby_credentials
        order by database_id, role for update`,
    );
    for (const row of rows) {
      const [id, role, sealed] = [String(row.database_id), String(row.role), String(row.sealed)];
      const before = sealed.split('.')[1] ?? '';
      if (before === first.kid && String(row.key_id) === first.kid) {
        result.unchanged += 1;
        continue;
      }
      const url = openRow('standby_credentials', id, role, sealed, keys);
      await tx.unsafe(
        `update platform.standby_credentials set sealed = $3, key_id = $4, updated_at = now()
          where database_id = $1 and role = $2`,
        [id, role, sealSecret(url, standbyCredentialAad(id, role), keys), first.kid],
      );
      result.changed[before] = (result.changed[before] ?? 0) + 1;
    }
  });
  return result;
}

/** The roles whose credentials both sides of a registered pair need when they change places. */
export const SWAP_ROLES = ['migrator', 'replicator', 'client', 'admin'] as const;

/** The opened URLs of one database by role: its registry's and its standby's. */
export interface SwapSides {
  registry: ReadonlyMap<string, string>;
  standby: ReadonlyMap<string, string>;
}

/**
 * Lets the registry and the standby of `id` change places, in one transaction: every sealed URL is
 * sealed again under the other table's additional data, `host` and `provider_ref` go with it (they
 * name the database at its host; `region` stays), and the standby's row says `switched`. A role that
 * only one table has moves too, so the other table lacks it afterwards; those of SWAP_ROLES must be in
 * both. All rows are locked before `decide(sides, tx)` is asked, which reads the databases themselves:
 * `swap`, `unchanged` (they changed places before) or a throw, and nothing is written.
 */
export async function swapStandbyCredentials(
  sql: postgres.Sql,
  id: string,
  keys: () => readonly RingKey[],
  decide: (sides: SwapSides, tx: postgres.TransactionSql) => Promise<'swap' | 'unchanged'>,
): Promise<'swapped' | 'unchanged'> {
  return (await sql.begin(async (tx) => {
    await tx.unsafe(`set local lock_timeout = '30s'`);
    const placeOf = async (table: 'databases' | 'database_standbys', key: string) => {
      const [row] = await tx.unsafe<{ host: string; ref: string }[]>(
        `select host, provider_ref::text as ref from platform.${table} where ${key} = $1 for update`,
        [id],
      );
      return row;
    };
    const database = await placeOf('databases', 'id');
    if (!database) throw new StandbyRegistryError(`database ${id} is not in the registry`);
    const standby = await placeOf('database_standbys', 'database_id');
    if (!standby) throw new StandbyRegistryError(`database ${id} has no standby in the registry`);
    for (const table of Object.keys(TABLES)) {
      await tx.unsafe(
        `select 1 from platform.${table} where database_id = $1 order by role for update`,
        [id],
      );
    }
    const ring = keyRing(keys);
    const sides: SwapSides = {
      registry: await openCredentials(tx, id, ring, 'database_credentials'),
      standby: await openCredentials(tx, id, ring, 'standby_credentials'),
    };
    for (const [side, { word }] of [
      [sides.registry, TABLES.database_credentials],
      [sides.standby, TABLES.standby_credentials],
    ] as const) {
      const missing = SWAP_ROLES.find((role) => !side.has(role));
      if (missing) {
        throw new StandbyRegistryError(
          `the ${word} credential of ${id} for role ${missing} is missing`,
        );
      }
    }
    if ((await decide(sides, tx)) === 'unchanged') return 'unchanged';

    await replaceCredentials(tx, id, 'database_credentials', sides.standby, ring);
    await replaceCredentials(tx, id, 'standby_credentials', sides.registry, ring);
    await tx.unsafe(
      `update platform.databases
          set host = $2, provider_ref = $3::text::jsonb, updated_at = now() where id = $1`,
      [id, standby.host, standby.ref],
    );
    await tx.unsafe(
      `update platform.database_standbys
          set host = $2, provider_ref = $3::text::jsonb, state = 'switched',
              lag_seconds = null, error = null, updated_at = now()
        where database_id = $1`,
      [id, database.host, database.ref],
    );
    return 'swapped';
  })) as 'swapped' | 'unchanged';
}

/** Makes `urls` the only credentials of `id` in `table`, each sealed for its row there. */
async function replaceCredentials(
  tx: Queryable,
  id: string,
  table: CredentialTable,
  urls: ReadonlyMap<string, string>,
  keys: readonly RingKey[],
): Promise<void> {
  const first = keys[0];
  if (!first) throw new StandbyRegistryError(NO_KEYS);
  await tx.unsafe(`delete from platform.${table} where database_id = $1`, [id]);
  for (const [role, url] of urls) {
    await tx.unsafe(
      `insert into platform.${table} (database_id, role, sealed, key_id) values ($1, $2, $3, $4)`,
      [id, role, sealSecret(url, TABLES[table].aad(id, role), keys), first.kid],
    );
  }
}

/**
 * Marks the standby of a pair of the environment as the old side of a switch: only the state, because
 * its URLs are the environment's. It adds no row. Answers whether the row changed.
 */
export async function markStandbySwitched(sql: Queryable, id: string): Promise<boolean> {
  const written = await sql.unsafe(
    `update platform.database_standbys
        set state = 'switched', lag_seconds = null, error = null, updated_at = now()
      where database_id = $1 and state <> 'switched'`,
    [id],
  );
  return written.count > 0;
}
