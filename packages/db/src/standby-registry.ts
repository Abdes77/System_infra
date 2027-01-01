// The standbys of the registry (track TS7C, docs/design/part-31.md 2.13 and 3.2): the rows of
// `platform.database_standbys` and the sealed connection URLs of `platform.standby_credentials`.
// Owner code: `sql` is always a migrator connection of the platform database (the migrator owns both
// tables; erp_admin only reads the first, erp_client neither). Not exported from the package entry;
// the standby commands (tools/standby) import it by path. The sealing and its rules are those of the
// registry's own credentials (seal.ts; `setCredential` and `resealCredentials` of
// packages/db/src/registry-write.ts) under the standby's own additional data, and like there the
// credential of `dispatch` is under a ring of its own (`ringOf` of seal.ts): a value of one ring is
// never sealed with the other, which every process of the app holds.
// No message thrown here holds a URL, a password, a sealed value or a key: ids and role names only.
import type postgres from 'postgres';
import { DbEnvError } from './env.ts';
import { DatabasesError, requireStandbyUrls } from './registry-write.ts';
import {
  credentialAad,
  type KeyRings,
  openSecret,
  type RingKey,
  ringOf,
  ringVariable,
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

/** Both key rings; a plain list is DATABASE_SECRET_KEYS alone, as `ringOf` takes it. */
export type Rings = KeyRings | RingKey[];

const noKeys = (role: string): string => `${ringVariable(role)} is not set`;

/** The keys of `rings` for `role`; a malformed ring of `dispatch` is a refusal like a missing one. */
function keysOf(role: string, rings: Rings): readonly RingKey[] {
  try {
    return ringOf(role, rings);
  } catch (e) {
    // The message names the variable and the entry number only (seal.ts, `parseKeyRing`).
    if (e instanceof DbEnvError) throw new StandbyRegistryError(e.message);
    throw e;
  }
}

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
 * Seals `url` under the first key of the role's ring and stores it for `(id, role)`. Its URL must
 * pass the rule of a registry credential (`requireStandbyUrls`), because a switch puts it there; the
 * login is looked at then, because a standby refuses the application roles until it is opened.
 * Returns the key id used. The standby must have its row.
 */
export async function setStandbyCredential(
  sql: Queryable,
  { id, role }: { id: string; role: string },
  url: string,
  rings: Rings,
): Promise<string> {
  try {
    requireStandbyUrls(id, [[role, url]]);
  } catch (e) {
    // The message names the id, the role and the rule only.
    if (e instanceof DatabasesError) throw new StandbyRegistryError(e.message);
    throw e;
  }
  const keys = keysOf(role, rings);
  const first = keys[0];
  if (!first) throw new StandbyRegistryError(noKeys(role));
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
  rings: Rings,
): string {
  const { word, aad } = TABLES[table];
  const what = `the ${word} credential of ${id} for role ${role}`;
  const keys = keysOf(role, rings);
  if (keys.length === 0) {
    throw new StandbyRegistryError(`${noKeys(role)}, so ${what} cannot be opened`);
  }
  try {
    return openSecret(sealed, aad(id, role), keys);
  } catch {
    const which = role === 'dispatch' ? ` of ${ringVariable(role)}` : '';
    throw new StandbyRegistryError(`${what} does not open with the keys${which}`);
  }
}

/** The opened URL of the standby of `id` for `role`. */
export async function openStandbyCredential(
  sql: Queryable,
  { id, role }: { id: string; role: string },
  rings: Rings,
): Promise<string> {
  const url = (await openCredentials(sql, id, rings, 'standby_credentials', [role])).get(role);
  if (url === undefined) {
    throw new StandbyRegistryError(`the standby credential of ${id} for role ${role} is missing`);
  }
  return url;
}

/**
 * The opened URLs of `id` in `table` by role: every role it has, or those of `roles` it has. One
 * that does not open is an error naming id and role; with `unopened` one of `dispatch` is left out
 * and its role pushed there. `rings` is a function that reads them, called only when there is a value
 * to open, or what it gives.
 */
export async function openCredentials(
  sql: Queryable,
  id: string,
  rings: Rings | (() => Rings),
  table: CredentialTable,
  roles?: readonly string[],
  unopened?: string[],
): Promise<Map<string, string>> {
  if (!Object.hasOwn(TABLES, table)) throw new TypeError('not a table of sealed credentials');
  const rows = await sql.unsafe(
    `select role, sealed from platform.${table} where database_id = $1 order by role`,
    [id],
  );
  const wanted = rows.filter((r) => roles === undefined || roles.includes(String(r.role)));
  const out = new Map<string, string>();
  if (wanted.length === 0) return out;
  const read = typeof rings === 'function' ? readRings(rings) : rings;
  for (const r of wanted) {
    const role = String(r.role);
    try {
      out.set(role, openRow(table, id, role, String(r.sealed), read));
    } catch (e) {
      if (!unopened || role !== 'dispatch' || !(e instanceof StandbyRegistryError)) throw e;
      unopened.push(role);
    }
  }
  return out;
}

/** The key rings of `read`; a malformed variable is a refusal like a missing one. */
function readRings(read: () => Rings): Rings {
  try {
    return read();
  } catch (e) {
    // The message names the variable and the entry number only (seal.ts, `parseKeyRing`).
    if (e instanceof DbEnvError) throw new StandbyRegistryError(e.message);
    throw e;
  }
}

/** What a reseal did, as `resealCredentials` of registry-write.ts reports it. */
export interface StandbyResealResult {
  first: string;
  /** Rows sealed again, counted by the key they were sealed with before. */
  changed: Record<string, number>;
  unchanged: number;
}

/**
 * Seals every standby credential of one ring that is not under its first key again under it, in one
 * transaction: a value that opens with no key of the list stops the run with nothing changed. `ring`
 * is a role it belongs to: `dispatch`, or any other for DATABASE_SECRET_KEYS.
 */
export async function resealStandbyCredentials(
  sql: postgres.Sql,
  rings: Rings,
  ring: 'client' | 'dispatch' = 'client',
): Promise<StandbyResealResult> {
  const keys = keysOf(ring, rings);
  const first = keys[0];
  if (!first) throw new StandbyRegistryError(noKeys(ring));
  const result: StandbyResealResult = { first: first.kid, changed: {}, unchanged: 0 };
  await sql.begin(async (tx) => {
    const rows = await tx.unsafe(
      `select database_id, role, sealed, key_id from platform.standby_credentials
        where (role = 'dispatch') = $1 order by database_id, role for update`,
      [ring === 'dispatch'],
    );
    for (const row of rows) {
      const [id, role, sealed] = [String(row.database_id), String(row.role), String(row.sealed)];
      const before = sealed.split('.')[1] ?? '';
      if (before === first.kid && String(row.key_id) === first.kid) {
        result.unchanged += 1;
        continue;
      }
      const url = openRow('standby_credentials', id, role, sealed, rings);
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
  /** `dispatch` when one of its credentials does not open and `withoutDispatch` lets it go. */
  unopened: readonly string[];
}

export interface SwapOptions {
  /**
   * Goes on when a credential of `dispatch` does not open (its ring is not in this shell): it is
   * deleted, because in the registry it would lead the job workers to the old side. Without it the
   * swap is refused. For a disaster, which no value that is not there may stop (Q31.34).
   */
  withoutDispatch?: boolean;
}

/**
 * Lets the registry and the standby of `id` change places, in one transaction: every sealed URL is
 * sealed again under the other table's additional data, `host` and `provider_ref` go with it (they
 * name the database at its host; `region` stays), and the standby's row says `switched`. A role that
 * only one table has moves too, so the other table lacks it afterwards; those of SWAP_ROLES must be in
 * both. The registry's credentials are others then, so the gate that staff open a database by has to
 * pass again (`platform.database_checks`, as `setCredential` of registry-write.ts ends it); a database
 * that is open goes on serving. All rows are locked before `decide(sides, tx)` is asked, which reads the databases themselves:
 * `swap`, `unchanged` (they changed places before) or a throw, and nothing is written.
 */
export async function swapStandbyCredentials(
  sql: postgres.Sql,
  id: string,
  rings: () => Rings,
  decide: (sides: SwapSides, tx: postgres.TransactionSql) => Promise<'swap' | 'unchanged'>,
  { withoutDispatch = false }: SwapOptions = {},
): Promise<'swapped' | 'unchanged'> {
  return (await sql.begin(async (tx) => {
    await tx.unsafe(`set local lock_timeout = '30s'`);
    const placeOf = async (table: 'databases' | 'database_standbys', key: string) => {
      const [row] = await tx.unsafe<{ host: string; ref: string; state: string }[]>(
        `select host, provider_ref::text as ref, state from platform.${table} where ${key} = $1 for update`,
        [id],
      );
      return row;
    };
    const database = await placeOf('databases', 'id');
    if (!database) throw new StandbyRegistryError(`database ${id} is not in the registry`);
    // Its `provider_ref` may hold the marks of a removal, which belong to that one row.
    if (database.state === 'retired') {
      throw new StandbyRegistryError(`database ${id} is retired in the registry`);
    }
    const standby = await placeOf('database_standbys', 'database_id');
    if (!standby) throw new StandbyRegistryError(`database ${id} has no standby in the registry`);
    for (const table of Object.keys(TABLES)) {
      await tx.unsafe(
        `select 1 from platform.${table} where database_id = $1 order by role for update`,
        [id],
      );
    }
    const read = readRings(rings);
    const unopened: string[] = [];
    const open = (table: CredentialTable) =>
      openCredentials(tx, id, read, table, undefined, withoutDispatch ? unopened : undefined);
    const sides: SwapSides = {
      registry: await open('database_credentials'),
      standby: await open('standby_credentials'),
      unopened,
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

    await replaceCredentials(tx, id, 'database_credentials', sides.standby, read);
    await replaceCredentials(tx, id, 'standby_credentials', sides.registry, read);
    await tx.unsafe(`delete from platform.database_checks where database_id = $1`, [id]);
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
  rings: Rings,
): Promise<void> {
  await tx.unsafe(`delete from platform.${table} where database_id = $1`, [id]);
  for (const [role, url] of urls) {
    const keys = keysOf(role, rings);
    const first = keys[0];
    if (!first) throw new StandbyRegistryError(noKeys(role));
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
