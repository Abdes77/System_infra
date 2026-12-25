// The owner's writes to the registry of tenant databases (docs/design/part-30.md 2.2, 2.10, 2.11;
// moved here from tools/db/databases.mjs by TS6BS06): a row, a state, a sealed credential, and the
// gate a database passes before it is opened. `sql` is the caller's migrator connection to the
// platform database, or a transaction on it. Owner code: `pnpm db:databases` and `pnpm db:create`
// call it by path, and nothing here is exported from the package entry, because app processes hold
// no migrator URL.
//
// Every refusal is a `DatabasesError`: a fixed sentence that names ids, role names and an error
// code at most, never a URL, a password, a sealed value or a key, and it has no `cause`. Any other error
// (of the driver) passes through; the caller scrubs it before it is shown.
import type postgres from 'postgres';
import {
  type DatabaseHost,
  type DatabaseKind,
  type DatabaseState,
  UnsafeDbRoleError,
} from './contract.ts';
import { type Env, loadDbEnv } from './env.ts';
import { connect, type DatabaseIdentity, readDatabaseIdentity } from './migrate.ts';
import { assertSafeDbRoleAt } from './role-safety.ts';
import { credentialAad, openSecret, type RingKey, sealSecret } from './seal.ts';
import { passwordsOf } from './url-scrub.ts';

type Queryable = postgres.Sql | postgres.TransactionSql;

/** The row of a credential: the registry id and the role without `erp_`, as `client`. */
export interface CredentialRef {
  id: string;
  role: string;
}

/** The columns `setDatabase` may change; the limits are whole numbers as decimal strings. */
export interface DatabaseChanges {
  id: string;
  acceptsNew?: boolean;
  state?: DatabaseState;
  maxTenants?: string;
  maxBytes?: string;
  host?: DatabaseHost;
  providerRef?: Record<string, unknown>;
}

const NO_KEYS = 'DATABASE_SECRET_KEYS is not set';

/** A refusal with a fixed sentence; never holds a value the operator typed. */
export class DatabasesError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'DatabasesError';
  }
}

/** Every registry row, retired ones included, with the role names of its credentials. */
export async function listDatabaseRows(sql: Queryable) {
  const rows = await sql.unsafe(
    `select d.id, d.kind, d.host, d.region, d.state, d.accepts_new,
            d.max_tenants::text as max_tenants, d.max_bytes::text as max_bytes,
            coalesce((select string_agg(c.role, ',' order by c.role)
                        from platform.database_credentials c where c.database_id = d.id), '') as roles
       from platform.databases d
      order by d.id`,
  );
  return rows.map((r) => ({
    id: String(r.id),
    kind: String(r.kind),
    host: String(r.host),
    region: String(r.region),
    state: String(r.state),
    acceptsNew: r.accepts_new === true,
    maxTenants: String(r.max_tenants),
    maxBytes: String(r.max_bytes),
    roles: String(r.roles) === '' ? [] : String(r.roles).split(','),
  }));
}

/**
 * Whether the platform database has the table of the regions (migration 3110). Asked before the
 * table is read: `sql` may be a transaction, which a statement on a missing table would end.
 */
async function hasRegions(sql: Queryable): Promise<boolean> {
  const [table] = await sql.unsafe(
    `select pg_catalog.to_regclass('platform.regions') is not null as present`,
  );
  return table?.present === true;
}

/**
 * Refuses a region without a row in `platform.regions`: a tenant there would answer 404 everywhere
 * and no loop would visit it. A region that is closed or served by another one (`ca`) passes.
 */
async function requireKnownRegion(sql: Queryable, region: string): Promise<void> {
  if (!(await hasRegions(sql))) return;
  const rows = await sql.unsafe(
    `select id from platform.regions order by id <> 'eu', id collate "C"`,
  );
  const known = rows.map((r) => String(r.id));
  if (known.includes(region)) return;
  throw new DatabasesError(`no region has that id; the regions are ${known.join(', ')}`);
}

/**
 * The regions that are open for new tenants and have no database one can be placed on (`shared`,
 * `active`, accepting), sorted: every sign-up there ends in `NO_DATABASE`. None without the table.
 */
export async function openRegionsWithoutDatabase(sql: Queryable): Promise<string[]> {
  if (!(await hasRegions(sql))) return [];
  const rows = await sql.unsafe(
    `select r.id from platform.regions r
      where r.open
        and not exists (select 1 from platform.databases d
                         where d.region = r.id and d.kind = 'shared' and d.state = 'active'
                           and d.accepts_new)
      order by r.id`,
  );
  return rows.map((r) => String(r.id));
}

/**
 * Registers a database: state `preparing`, not accepting new tenants (a database takes tenants
 * only after it has been migrated and `set` has opened it). Returns the id. A region that
 * `platform.regions` does not name is refused, and nothing is written.
 */
export async function addDatabase(
  sql: Queryable,
  args: { id: string; kind: DatabaseKind; region: string; host: DatabaseHost; note?: string },
): Promise<string> {
  await requireKnownRegion(sql, args.region);
  try {
    await sql.unsafe(
      `insert into platform.databases (id, region, note, kind, host, state, accepts_new)
       values ($1, $2, $3, $4, $5, 'preparing', false)`,
      [args.id, args.region, args.note ?? null, args.kind, args.host],
    );
  } catch (e) {
    if ((e as { code?: unknown } | null)?.code === '23505')
      throw new DatabasesError(`database ${args.id} is already registered`);
    throw e;
  }
  return args.id;
}

/** The URL the environment names for `id` as the migrator, else undefined. */
function environmentUrlOf(id: string, vars: Env): string | undefined {
  const { tenantUrls } = loadDbEnv('migrator', vars);
  return Object.hasOwn(tenantUrls, id) ? tenantUrls[id] : undefined;
}

/**
 * The migrator's URL of `id`: the environment's, else the opened sealed `migrator` credential of
 * the registry (read directly: the migrator owns the table). Pushes the password onto `secrets`.
 */
async function migratorUrl(
  sql: Queryable,
  id: string,
  vars: Env,
  keys: RingKey[],
  secrets: string[],
): Promise<string> {
  let url = environmentUrlOf(id, vars);
  if (url === undefined) {
    let stored: string | null;
    try {
      stored = await openCredential(sql, { id, role: 'migrator' }, keys);
    } catch (e) {
      // This path has always said it without the row's name.
      if (e instanceof DatabasesError && keys.length === 0) throw new DatabasesError(NO_KEYS);
      throw e;
    }
    if (stored === null) {
      throw new DatabasesError(
        `database ${id} has no environment URL and no migrator credential, so it cannot be checked`,
      );
    }
    url = stored;
  }
  rememberPasswords(url, secrets);
  return url;
}

/** Adds the password of `url`, as written and decoded, to `secrets` (the rule of url-scrub.ts). */
function rememberPasswords(url: string, secrets: string[]): void {
  secrets.push(...passwordsOf(url));
}

/**
 * The gate of `--state active` and `--accepts-new true` (design 2.11): the database, reached as
 * the migrator, must hold `hosting.settings.database_id` equal to `id` and no pending tenant
 * migration of this build. Throws `DatabasesError` with the reason otherwise.
 */
export async function requireMigrated(
  sql: Queryable,
  id: string,
  vars: Env,
  keys: RingKey[],
  secrets: string[] = [],
): Promise<void> {
  const url = await migratorUrl(sql, id, vars, keys, secrets);
  let identity: DatabaseIdentity;
  const tenantSql = connect(url);
  try {
    identity = await readDatabaseIdentity(tenantSql);
  } catch (e) {
    const given = (e as { code?: unknown } | null)?.code;
    const code = typeof given === 'string' ? ` (${given})` : '';
    throw new DatabasesError(`database ${id} cannot be read as the migrator${code}`);
  } finally {
    await tenantSql.end({ timeout: 5 });
  }
  if (identity.databaseId === null) {
    throw new DatabasesError(
      `database ${id} holds no id of its own yet; migrate it with its environment URL first`,
    );
  }
  if (identity.databaseId !== id) {
    throw new DatabasesError(
      `the database reached for ${id} says it is ${identity.databaseId}; migrate it under its own id first`,
    );
  }
  if (identity.pendingTenantMigrations.length > 0) {
    throw new DatabasesError(
      `database ${id} has ${identity.pendingTenantMigrations.length} pending tenant migration(s); migrate it with its environment URL first`,
    );
  }
}

/** The roles whose stored credential must log in as a safe role before a database is opened. */
const CHECKED_ROLES = ['client', 'admin'] as const;

/** Whether `url` logs in as `erp_<role>`, the user `pnpm db:databases set-credential` asks for. */
function logsInAs(role: string, url: string): boolean {
  try {
    return decodeURIComponent(new URL(url).username) === `erp_${role}`;
  } catch {
    return false;
  }
}

/**
 * The other half of the gate (finding TS6A-F1): the stored `client` and `admin` credentials of
 * `id` log in, as roles that pass `assertSafeDbRoleAt`. The start-up check reads the environment's
 * URLs only, so nothing else looks at a role that only a sealed credential names. A role without a
 * stored credential is not looked at: no process reaches the database through the registry with it.
 *
 * The user must also be `erp_<role>`: `assertSafeDbRoleAt` tells `erp_admin` from `erp_client` by
 * its rights on `platform` and `staff`, which a database that holds tenant data only does not have.
 */
export async function requireSafeRoles(
  sql: Queryable,
  id: string,
  keys: RingKey[],
  secrets: string[] = [],
): Promise<void> {
  for (const role of CHECKED_ROLES) {
    const url = await openCredential(sql, { id, role }, keys);
    if (url === null) continue;
    rememberPasswords(url, secrets);
    try {
      await assertSafeDbRoleAt(role, [url]);
    } catch (e) {
      throw new DatabasesError(
        e instanceof UnsafeDbRoleError
          ? `the ${role} credential of ${id} logs in as a role that is not safe (${e.reason})`
          : `the ${role} credential of ${id} could not be checked`,
      );
    }
    if (!logsInAs(role, url)) {
      throw new DatabasesError(
        `the ${role} credential of ${id} logs in as a role that is not safe (not erp_${role})`,
      );
    }
  }
}

/**
 * Changes the given columns of one row (`updated_at` set). `--state active` and `--accepts-new
 * true` first pass `requireMigrated` and `requireSafeRoles`. `DATABASE_IN_USE` of the state guard
 * is a plain sentence. `ctx` is `{ vars, keys, secrets }` for the gate.
 *
 * The mark `removing` in `provider_ref` lets `removeDatabase` (create.ts) drop the database without
 * looking into it again, so it holds only for the row it was set on: it is never written here, and
 * a row that has it takes no other state, host or reference.
 */
export async function setDatabase(
  sql: Queryable,
  args: DatabaseChanges,
  ctx: { vars: Env; keys: RingKey[]; secrets: string[] } = { vars: {}, keys: [], secrets: [] },
): Promise<void> {
  const [row] = await sql.unsafe(`select id from platform.databases where id = $1`, [args.id]);
  if (!row) throw new DatabasesError(`no database ${args.id} in the registry`);
  if (args.providerRef && Object.hasOwn(args.providerRef, 'removing')) {
    throw new DatabasesError('the mark removing is set only by the removal of a database');
  }
  if (args.state === 'active' || args.acceptsNew === true) {
    await requireMigrated(sql, args.id, ctx.vars, ctx.keys, ctx.secrets);
    await requireSafeRoles(sql, args.id, ctx.keys, ctx.secrets);
  }
  const sets: string[] = [];
  const params: postgres.ParameterOrJSON<never>[] = [args.id];
  const put = (column: string, value: postgres.ParameterOrJSON<never>, cast = ''): void => {
    params.push(value);
    sets.push(`${column} = $${params.length}${cast}`);
  };
  if (args.acceptsNew !== undefined) put('accepts_new', args.acceptsNew);
  if (args.state !== undefined) put('state', args.state);
  if (args.maxTenants !== undefined) put('max_tenants', args.maxTenants, '::int');
  if (args.maxBytes !== undefined) put('max_bytes', args.maxBytes, '::bigint');
  if (args.host !== undefined) put('host', args.host);
  if (args.providerRef !== undefined) {
    put('provider_ref', args.providerRef as postgres.JSONValue, '::jsonb');
  }
  sets.push('updated_at = now()');
  const keepsMark =
    (args.state === undefined || args.state === 'retired') &&
    args.host === undefined &&
    args.providerRef === undefined;
  // In the update itself: a mark that another run commits meanwhile is seen after the row lock.
  const unmarked = keepsMark ? '' : ` and not (provider_ref ? 'removing')`;
  let changed: number;
  try {
    const result = await sql.unsafe(
      `update platform.databases set ${sets.join(', ')} where id = $1${unmarked}`,
      params,
    );
    changed = result.count;
  } catch (e) {
    if ((e as { message?: unknown } | null)?.message === 'DATABASE_IN_USE') {
      throw new DatabasesError(
        `database ${args.id} still serves tenants, so it cannot be disabled or retired`,
      );
    }
    throw e;
  }
  if (changed === 0) {
    throw new DatabasesError(
      `the removal of database ${args.id} has begun, so its state, host and reference stay; finish the removal`,
    );
  }
}

/**
 * Seals `url` (already checked) under the first key and stores it for `(id, role)`. Returns the
 * key id used. The database must be in the registry.
 */
export async function setCredential(
  sql: Queryable,
  { id, role }: CredentialRef,
  url: string,
  keys: RingKey[],
): Promise<string> {
  const first = keys[0];
  if (!first) throw new DatabasesError(NO_KEYS);
  const [row] = await sql.unsafe(`select id from platform.databases where id = $1`, [id]);
  if (!row) throw new DatabasesError(`no database ${id} in the registry`);
  const sealed = sealSecret(url, credentialAad(id, role), keys);
  await sql.unsafe(
    `insert into platform.database_credentials (database_id, role, sealed, key_id)
     values ($1, $2, $3, $4)
     on conflict (database_id, role)
     do update set sealed = excluded.sealed, key_id = excluded.key_id, updated_at = now()`,
    [id, role, sealed, first.kid],
  );
  return first.kid;
}

/**
 * The opened credential of `(id, role)`: a secret. Null when no row is stored; a refusal naming the
 * id and the role when it does not open or no key is set.
 */
export async function openCredential(
  sql: Queryable,
  { id, role }: CredentialRef,
  keys: RingKey[],
): Promise<string | null> {
  const [row] = await sql.unsafe(
    `select sealed from platform.database_credentials where database_id = $1 and role = $2`,
    [id, role],
  );
  if (!row) return null;
  if (keys.length === 0) {
    throw new DatabasesError(`the ${role} credential of ${id} cannot be opened: ${NO_KEYS}`);
  }
  try {
    return openSecret(String(row.sealed), credentialAad(id, role), keys);
  } catch {
    throw new DatabasesError(`the ${role} credential of ${id} does not open with the keys`);
  }
}

/** The key id a sealed value names (its second part), or '' when it has none. */
const kidOf = (sealed: string): string => sealed.split('.')[1] ?? '';

/** What `resealCredentials` did; `changed` counts by the key id a value was sealed with before. */
export interface ResealResult {
  first: string;
  changed: Record<string, number>;
  unchanged: number;
}

/**
 * Re-encrypts every credential not sealed under the first key with the first key, in one
 * transaction: a value that opens with no key of the list stops the whole run with nothing
 * changed. Returns `{ first, changed: { <key id>: n }, unchanged }` (`changed` counts by the key
 * the value was sealed with before).
 */
export async function resealCredentials(sql: postgres.Sql, keys: RingKey[]): Promise<ResealResult> {
  const first = keys[0];
  if (!first) throw new DatabasesError(NO_KEYS);
  return await sql.begin(async (tx) => {
    const rows = await tx.unsafe(
      `select database_id, role, sealed, key_id from platform.database_credentials
        order by database_id, role for update`,
    );
    const result: ResealResult = { first: first.kid, changed: {}, unchanged: 0 };
    for (const row of rows) {
      const id = String(row.database_id);
      const role = String(row.role);
      const sealed = String(row.sealed);
      const before = kidOf(sealed);
      if (before === first.kid && String(row.key_id) === first.kid) {
        result.unchanged += 1;
        continue;
      }
      let next = sealed;
      if (before !== first.kid) {
        let url: string;
        try {
          url = openSecret(sealed, credentialAad(id, role), keys);
        } catch {
          throw new DatabasesError(
            `the credential of ${id} for role ${role} does not open with the keys; nothing was changed`,
          );
        }
        next = sealSecret(url, credentialAad(id, role), keys);
      }
      await tx.unsafe(
        `update platform.database_credentials
            set sealed = $3, key_id = $4, updated_at = now()
          where database_id = $1 and role = $2`,
        [id, role, next, first.kid],
      );
      result.changed[before] = (result.changed[before] ?? 0) + 1;
    }
    return result;
  });
}
