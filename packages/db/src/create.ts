// A tenant database from nothing to `active` (docs/design/part-30.md 2.10; TS6BS10): its row, the
// empty database at its host, the login roles, their sealed credentials, the migrations, the look
// at the two app roles, and the state. Every stage first uses what an earlier run left, so a run
// that stopped anywhere is started again with the same id; a failed one is never cleaned up here.
// Two runs with one id take turns (an advisory lock on the platform database).
//
// `removeDatabase` (TS6BS10a) is the one place of the product that drops a database.
//
// Roles belong to a server, not to a database, so a server holds one tenant database: a new
// password on a server in use would take the first one offline. The exception is the local server
// (a loopback host), whose roles and passwords `pnpm db:setup` made: no password is ever set there.
//
// Owner code: `pnpm db:create` calls it by path, and nothing here is exported from the package
// entry. Every error is a fixed sentence with ids, role names and a code at most, without a cause:
// a `CreateDatabaseError`, or the like one of the part that failed (`HostError`,
// `DatabaseRolesError`, `DatabasesError`). What the caller's `onStage` throws passes unchanged.
import { randomInt } from 'node:crypto';
import type postgres from 'postgres';
import type { DatabaseKind, DbRole } from './contract.ts';
import { DbEnvError, type Env, loadDbEnv, localDbEnv } from './env.ts';
import {
  checkDatabaseId,
  type HostAdapter,
  type HostDatabase,
  HostError,
  type HostKind,
  hostFor,
  LOOPBACK_HOSTS,
  type ProviderRef,
  plainHost,
} from './hosts/index.ts';
import { checkServerVersion, parseOwnerUrl } from './hosts/postgres.ts';
import {
  DATABASE_ROLES,
  type DatabaseRole,
  DatabaseRolesError,
  ensureDatabaseRoles,
  newRolePassword,
} from './hosts/roles.ts';
import {
  connect,
  migrate,
  quoteIdent,
  readDatabaseIdentity,
  standbyRefusal,
  withTryLock,
} from './migrate.ts';
import { codeSuffix, registryEnv } from './migrate-targets.ts';
import { environmentUrl, forgetCredential } from './registry.ts';
import {
  addDatabase,
  DatabasesError,
  openCredential,
  requireMigrated,
  requireSafeRoles,
  setCredential,
  setDatabase,
} from './registry-write.ts';
import { loadSecretKeys, type RingKey } from './seal.ts';
import { passwordsOf } from './url-scrub.ts';

export type CreateStage =
  | 'registered'
  | 'host'
  | 'roles'
  | 'credentials'
  | 'migrated'
  | 'safe'
  | 'active';

export interface CreateDatabaseOptions {
  id: string;
  kind: Exclude<DatabaseKind, 'restore'>;
  region: string;
  host: HostKind;
  note?: string;
  /** What `registryEnv` answers, as by default: the URLs, the keys, and Neon's key and address. */
  env?: Env;
  /** Host `postgres`: the owner URL of the empty database; not needed once the credentials are stored. */
  ownerUrl?: string;
}

export interface CreateDatabaseDeps {
  hostFor?: typeof hostFor;
  /** Called after each stage, also after one an earlier run had done. */
  onStage?(stage: CreateStage): void | Promise<void>;
  /** Gets warnings only, one line each. */
  log?(line: string): void;
  /** Tests only: other login roles than `DATABASE_ROLES`. */
  roles?: readonly DatabaseRole[];
  /** Tests only: replaced only together with `roles` of scratch names (refused otherwise). */
  isLoopback?(host: string): boolean;
}

export interface CreateDatabaseResult {
  id: string;
  /** The database was `active` before; nothing was changed. */
  already: boolean;
  /** The optional roles (`erp_backup`) this database does without. */
  skippedRoles: string[];
}

export class CreateDatabaseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CreateDatabaseError';
  }
}

const RUNBOOK = 'docs/RUNBOOK.md, "Create a dedicated database"';
const STANDBY_REFUSED =
  'a standby is configured (STANDBY_URLS): a database without a standby of its own would stop ' +
  `every release until track TS7C; ${RUNBOOK}`;
const STANDBY_WARNING =
  'the platform database is the primary of a standby: if the GitHub secret STANDBY_URLS is set, ' +
  `every release stops once this database exists, until track TS7C; ${RUNBOOK}`;

const REGISTRY_FAILED = 'the registry of the platform database could not be read or written';

/** The advisory lock of every run that creates or removes the database `id`. */
const lockOf = (id: string): string => `erp:db-create:${id}`;

/** Whether a variable of any role names the URL of `id`: it would win over a stored credential. */
function namedByEnvironment(id: string, env: Env): boolean {
  if (id === 'main') return true;
  const name = `TENANT_DATABASE_URL_${id.toUpperCase()}`;
  return ['', 'CLIENT_', 'ADMIN_', 'MIGRATOR_', 'DISPATCH_'].some((prefix) => env[prefix + name]);
}

interface RegistryRow {
  kind: string;
  region: string;
  host: HostKind;
  state: string;
  providerRef: ProviderRef;
}

async function readRow(sql: postgres.Sql, id: string): Promise<RegistryRow | null> {
  const [row] = await sql.unsafe(
    `select kind, region, host, state, provider_ref as "providerRef"
       from platform.databases where id = $1`,
    [id],
  );
  return row ? (row as unknown as RegistryRow) : null;
}

/** Migration 3010 brings the table; the stage `migrated` writes to it. */
async function requireVersionsTable(sql: postgres.Sql): Promise<void> {
  const [table] = await sql.unsafe(
    `select pg_catalog.to_regclass('platform.database_versions') is not null as present`,
  );
  if (table?.present) return;
  throw new CreateDatabaseError(
    'the platform database lacks migration 3010; run pnpm db:migrate first',
  );
}

/** Whether the platform database is marked as the primary of a standby (tools/standby). */
async function isStandbyPrimary(sql: postgres.Sql): Promise<boolean> {
  const [table] = await sql.unsafe(
    `select pg_catalog.to_regclass('standby.state') is not null as present`,
  );
  if (!table?.present) return false;
  const [state] = await sql.unsafe('select role from standby.state where id = 1');
  return state?.role === 'primary';
}

/**
 * The stored credentials of `id` by credential name: the URL, or null for one that does not open
 * with the keys. A role without a credential is not in the map.
 */
async function readStored(
  sql: postgres.Sql,
  id: string,
  roles: readonly DatabaseRole[],
  keys: RingKey[],
): Promise<Map<string, string | null>> {
  const stored = new Map<string, string | null>();
  for (const { credential: role } of roles) {
    try {
      const url = await openCredential(sql, { id, role }, keys);
      if (url !== null) stored.set(role, url);
    } catch (error) {
      if (!(error instanceof DatabasesError)) throw error;
      stored.set(role, null);
    }
  }
  return stored;
}

/** `<host>:<port>` of a database URL; null for a text that is no URL. */
function serverOf(url: string): string | null {
  try {
    const parsed = new URL(url);
    return `${plainHost(parsed)}:${parsed.port || '5432'}`;
  } catch {
    return null;
  }
}

/**
 * Throws when the server of `ownerUrl` already serves a database of the environment or of another
 * registry row. A credential of another row that does not open is left to `ensureDatabaseRoles`,
 * which looks on the server itself.
 */
async function refuseUsedServer(
  sql: postgres.Sql,
  id: string,
  ownerUrl: string,
  env: Env,
  keys: RingKey[],
): Promise<void> {
  const { platformUrl, tenantUrls } = loadDbEnv('migrator', env);
  const urls: (string | null)[] = [platformUrl, ...Object.values(tenantUrls)];
  const others = await sql.unsafe(
    `select database_id from platform.database_credentials
      where role = 'migrator' and database_id <> $1`,
    [id],
  );
  for (const { database_id: other } of others) {
    try {
      urls.push(await openCredential(sql, { id: String(other), role: 'migrator' }, keys));
    } catch (error) {
      if (!(error instanceof DatabasesError)) throw error;
    }
  }
  const server = serverOf(ownerUrl);
  if (urls.some((url) => url !== null && serverOf(url) === server)) {
    throw new CreateDatabaseError(
      `the server of database ${id} already serves another database, whose logins new passwords ` +
        'would lock out; each database needs a server of its own',
    );
  }
}

/** The passwords of the local server's roles by role name, as `pnpm db:setup` set them. */
function localPasswords(): Map<string, string> {
  const urls = Object.values(localDbEnv('dev')).map((url) => new URL(url ?? ''));
  return new Map(urls.map((url) => [url.username, url.password]));
}

/**
 * Stage 3 on the server of `ownerUrl`: brings it to `roles` and answers, by role name, the
 * passwords whose credentials are to be stored. A stored credential that opens keeps its password.
 * `ready` is the last look before a password is set.
 *
 * The host `neon` finds a project by its name, and that can be one of another platform with the
 * same id, whose database has the same name and owner (no `server_in_use`). A run migrates only
 * after its credentials are stored, so a migrated database without one is not this registry's.
 */
async function makeRoles(
  id: string,
  ownerUrl: string,
  roles: readonly DatabaseRole[],
  stored: ReadonlyMap<string, string | null>,
  local: boolean,
  ready: () => Promise<void>,
): Promise<Map<string, string>> {
  const owner = connect(ownerUrl);
  try {
    const [server] = await owner.unsafe(
      `select pg_catalog.current_setting('server_version_num')::integer as version,
              array(select rolname::text from pg_catalog.pg_roles) as roles,
              coalesce(pg_catalog.to_regnamespace('tenant'),
                       pg_catalog.to_regnamespace('hosting')) is not null as migrated`,
    );
    checkServerVersion(Number(server?.version));
    if (!local && stored.size === 0 && server?.migrated !== false) {
      throw new CreateDatabaseError(
        `the database found for ${id} is in use already, and no credential of it is stored here: ` +
          'it can belong to another platform; no password was changed',
      );
    }
    const existing = new Set(server?.roles as string[]);
    const passwords = new Map<string, string>();
    const kept = local ? localPasswords() : new Map<string, string>();
    if (!local) {
      for (const role of roles) {
        const url = stored.get(role.credential);
        if (url && existing.has(role.name)) continue;
        // A role that is gone gets the password its credential holds.
        passwords.set(role.name, (url && passwordsOf(url).at(-1)) || newRolePassword());
      }
    }
    await ready();
    const result = await ensureDatabaseRoles(owner, {
      database: decodeURIComponent(new URL(ownerUrl).pathname.slice(1)),
      roles,
      password: (role) => passwords.get(role.name) ?? null,
    });
    const toStore = new Map<string, string>();
    for (const name of [...result.created, ...result.passwordSet, ...result.kept]) {
      const password = passwords.get(name) ?? kept.get(name);
      if (password !== undefined) toStore.set(name, password);
    }
    return toStore;
  } catch (error) {
    if (local && error instanceof DatabaseRolesError && error.code === 'role_missing') {
      throw new CreateDatabaseError(
        `the login role ${error.role} is missing on the local server; run pnpm db:setup`,
      );
    }
    throw error;
  } finally {
    await owner.end({ timeout: 5 });
  }
}

/** The URL of `role`: that of the owner with another login and, for a pooled role, the pooler. */
function credentialUrl(made: HostDatabase, role: DatabaseRole, password: string): string {
  const url = new URL(made.ownerUrl);
  url.username = role.name;
  url.password = password;
  if (role.connection === 'pooled' && made.poolerHost !== null) url.hostname = made.poolerHost;
  return url.href;
}

/** Drops this process's opened credentials of `id`. */
function forgetCredentials(id: string, env: Env): void {
  for (const role of ['client', 'admin', 'migrator'] satisfies DbRole[]) {
    try {
      forgetCredential(id, role, env);
    } catch (error) {
      // Without a platform URL of the role this process cannot have opened one.
      if (!(error instanceof DbEnvError)) throw error;
    }
  }
}

/** `error` when it is a fixed sentence already, else `doing` with the error's code. */
function sentenceOf(error: unknown, doing: string): Error {
  if (
    error instanceof CreateDatabaseError ||
    error instanceof HostError ||
    error instanceof DatabaseRolesError ||
    error instanceof DatabasesError
  ) {
    return error;
  }
  // Names variables only.
  if (error instanceof DbEnvError) return new CreateDatabaseError(error.message);
  return new CreateDatabaseError(doing + codeSuffix(error));
}

/** One run for one id, under its lock. */
interface Run {
  /** The migrator's connection to the platform database; it holds the lock. */
  sql: postgres.Sql;
  /** What the run is doing, as the sentence of an error that has none of its own. */
  doing: string;
  /** Throws when the lock is lost: the driver opens a new connection without an error. */
  holdsLock(): Promise<void>;
  /** Runs a function of the caller: its error ends the run unchanged. */
  ends<T>(call: () => T | Promise<T>): Promise<T>;
}

/** Runs `work` alone among the runs for the database `id`; every error becomes a fixed sentence. */
async function exclusively<T>(
  id: string,
  env: Env,
  onWait: () => void,
  work: (run: Run) => Promise<T>,
): Promise<T> {
  let ending: { error: unknown } | undefined;
  const ends: Run['ends'] = async (call) => {
    try {
      return await call();
    } catch (error) {
      ending ??= { error };
      throw error;
    }
  };
  let sql: postgres.Sql | undefined;
  let run: Run | undefined;
  try {
    const platform = connect(loadDbEnv('migrator', env).platformUrl);
    sql = platform;
    const locked = (backend: number): Promise<T> => {
      const holdsLock = async () => {
        const [now] = await platform
          .unsafe('select pg_catalog.pg_backend_pid() as backend')
          .catch(() => []);
        if (Number(now?.backend) === backend) return;
        throw new CreateDatabaseError(
          `the run for database ${id} lost its lock and stopped; run it again`,
        );
      };
      run = { sql: platform, doing: REGISTRY_FAILED, holdsLock, ends };
      return work(run);
    };
    return await withTryLock(platform, lockOf(id), locked, undefined, onWait);
  } catch (error) {
    if (ending) throw ending.error;
    throw sentenceOf(error, run?.doing ?? REGISTRY_FAILED);
  } finally {
    await sql?.end({ timeout: 5 });
  }
}

/** Refuses a run that its row does not allow; an `active` one is answered by the caller. */
function checkRow(
  row: RegistryRow | null,
  { id, kind, region, host }: CreateDatabaseOptions,
  warn: (line: string) => void,
): void {
  if (!row) return;
  const same = row.kind === kind && row.region === region && row.host === host;
  if (row.state === 'active') {
    if (!same) warn(`database ${id} is active with another kind, region or host`);
  } else if (row.state !== 'preparing') {
    throw new CreateDatabaseError(
      `database ${id} is ${row.state}; an id is never used for a second database`,
    );
  } else if (!same) {
    throw new CreateDatabaseError(
      `database ${id} was begun with another kind, region or host; go on with those`,
    );
  }
}

/**
 * Creates the tenant database `opts.id`, or goes on with it where an earlier run stopped, and ends
 * with its row `active`. `accepts_new` stays false: an operator opens the database (docs/DECISIONS.md,
 * TS6BS10). What can be known at the start is refused before the run leaves a trace.
 */
export async function createDatabase(
  opts: CreateDatabaseOptions,
  deps: CreateDatabaseDeps = {},
): Promise<CreateDatabaseResult> {
  const { id, kind, region, host } = opts;
  const roles = deps.roles ?? DATABASE_ROLES;
  if (deps.isLoopback && (!deps.roles || roles.some((role) => role.name.startsWith('erp_')))) {
    throw new CreateDatabaseError('isLoopback is replaced only together with roles of other names');
  }
  const isLoopback = deps.isLoopback ?? ((name: string) => LOOPBACK_HOSTS.has(name));
  const isLocal = (url: string) => isLoopback(plainHost(new URL(url)));
  checkDatabaseId(id);
  if (id === 'platform')
    throw new CreateDatabaseError('a tenant database cannot be named platform');
  const env = registryEnv(undefined, opts.env);
  if (namedByEnvironment(id, env)) {
    throw new CreateDatabaseError(
      `database ${id} is named by a URL of the environment, which would win over its credentials`,
    );
  }
  const warn = (line: string): void => deps.log?.(line);
  const waiting = () => warn(`another run for database ${id} is under way; waiting for it`);

  return await exclusively(id, env, waiting, async (run) => {
    const { sql, holdsLock } = run;
    const done = (stage: CreateStage) => run.ends(() => deps.onStage?.(stage));

    await requireVersionsTable(sql);
    const row = await readRow(sql, id);
    checkRow(row, opts, warn);
    if (row?.state === 'active') return { id, already: true, skippedRoles: [] };

    if (standbyRefusal(opts.env ?? process.env)) throw new CreateDatabaseError(STANDBY_REFUSED);
    const keys = loadSecretKeys(env);
    if (keys.length === 0) throw new CreateDatabaseError('DATABASE_SECRET_KEYS is not set');
    const adapter = (deps.hostFor ?? hostFor)(host, {
      env,
      ownerUrl: opts.ownerUrl,
      // Neon is asked for nothing once another run may hold the lock.
      beforeCall: holdsLock,
    });
    adapter.checkRegion(region);
    if (host === 'neon' && !env.NEON_API_KEY) {
      throw new CreateDatabaseError('NEON_API_KEY is not set');
    }
    const stored = await readStored(sql, id, roles, keys);
    // Stages 2 to 4 repeat without harm, and they need the owner. Of a database made by hand only
    // the operator has its URL; once the credentials are stored the run goes on without it.
    const stands = roles.every((role) =>
      stored.has(role.credential) ? stored.get(role.credential) !== null : !role.required,
    );
    const withoutOwner = host === 'postgres' && !opts.ownerUrl && stands;
    const refuseUsed = async (url: string) => {
      if (!isLocal(url)) await refuseUsedServer(sql, id, url, env, keys);
    };
    if (host === 'postgres' && !withoutOwner) await refuseUsed(parseOwnerUrl(opts.ownerUrl).href);
    if (await isStandbyPrimary(sql)) warn(STANDBY_WARNING);

    if (!row) await addDatabase(sql, { id, kind, region, host, note: opts.note });
    await done('registered');

    const credentials = new Set([...stored].flatMap(([role, url]) => (url === null ? [] : [role])));
    if (withoutOwner) {
      await done('host');
      await done('roles');
    } else {
      await holdsLock();
      const made = await adapter.create({
        id,
        kind,
        region,
        providerRef: row?.providerRef ?? {},
        saveRef: async (providerRef) => {
          await holdsLock();
          await setDatabase(sql, { id, providerRef });
        },
      });
      await done('host');

      run.doing = `the server of database ${id} could not be prepared`;
      await refuseUsed(made.ownerUrl);
      const local = isLocal(made.ownerUrl);
      const passwords = await makeRoles(id, made.ownerUrl, roles, stored, local, holdsLock);
      await done('roles');

      run.doing = `the credentials of database ${id} could not be stored`;
      await holdsLock();
      await sql.begin(async (tx) => {
        for (const role of roles) {
          const password = passwords.get(role.name);
          if (password === undefined) continue;
          const url = credentialUrl(made, role, password);
          await setCredential(tx, { id, role: role.credential }, url, keys);
          credentials.add(role.credential);
        }
      });
      forgetCredentials(id, env);
    }
    await done('credentials');

    run.doing = `database ${id} could not be migrated`;
    await holdsLock();
    const { failed } = await migrate({ env, databaseId: id, log: () => {} });
    if (failed[0]) throw new CreateDatabaseError(`${run.doing}: ${failed[0].message}`);
    await done('migrated');

    run.doing = `database ${id} could not be checked`;
    for (const role of ['client', 'admin']) {
      // `requireSafeRoles` passes over a role without one.
      if (!credentials.has(role)) {
        throw new CreateDatabaseError(`database ${id} has no ${role} credential`);
      }
    }
    await requireMigrated(sql, id, env, keys);
    await requireSafeRoles(sql, id, keys);
    await done('safe');

    run.doing = `database ${id} could not be opened`;
    await holdsLock();
    if ((await readRow(sql, id))?.state !== 'preparing') {
      throw new CreateDatabaseError(`the state of database ${id} was changed during the run`);
    }
    await setDatabase(sql, { id, state: 'active' }, { vars: env, keys, secrets: [] });
    await done('active');
    const skipped = roles.filter((role) => !credentials.has(role.credential));
    return { id, already: false, skippedRoles: skipped.map((role) => role.name) };
  });
}

export interface RemoveDatabaseOptions {
  id: string;
  /** The id once more. */
  confirm: string;
  /** As for `createDatabase`. */
  env?: Env;
}

export interface RemoveDatabaseDeps {
  hostFor?: typeof hostFor;
  /** Gets warnings only, one line each. */
  log?(line: string): void;
  /**
   * Tests only: which databases of the owner's server belong to the project. By default all, but on
   * a loopback server, which every test and every project of the Neon stand-in shares, the owner's own.
   */
  inProject?(database: string): boolean;
}

export interface RemoveDatabaseResult {
  id: string;
  /**
   * False: nothing was dropped, because the host holds none (any more), or because it was made by
   * hand (host `postgres`) and is removed by hand there.
   */
  hostRemoved: boolean;
}

/** The schemas of a database in use: a tenant's data, who is served, the platform's own data. */
const SCHEMAS_IN_USE = ['tenant', 'hosting', 'platform'];

async function holdsSchema(sql: postgres.Sql, schemas: readonly string[]): Promise<boolean> {
  const [row] = await sql.unsafe(
    'select exists (select 1 from pg_catalog.pg_namespace where nspname = any($1::text[])) as held',
    [[...schemas]],
  );
  return row?.held !== false;
}

/** The databases the owner can connect to on its server that hold a schema of `SCHEMAS_IN_USE`. */
async function databasesInUse(
  owner: postgres.Sql,
  ownerUrl: string,
  inProject: RemoveDatabaseDeps['inProject'],
): Promise<string[]> {
  const url = new URL(ownerUrl);
  const own = decodeURIComponent(url.pathname.slice(1));
  const shared = LOOPBACK_HOSTS.has(plainHost(url));
  const belongs = inProject ?? ((name: string) => !shared || name === own);
  const rows = await owner.unsafe(
    `select datname::text as name from pg_catalog.pg_database
      where datallowconn and pg_catalog.has_database_privilege(oid, 'connect') order by 1`,
  );
  const inUse: string[] = [];
  for (const name of rows.map((row) => String(row.name)).filter(belongs)) {
    url.pathname = `/${encodeURIComponent(name)}`;
    const sql = connect(url.href);
    try {
      if (await holdsSchema(sql, SCHEMAS_IN_USE)) inUse.push(name);
    } finally {
      await sql.end({ timeout: 5 });
    }
  }
  return inUse;
}

/** What a transaction throws to be rolled back when it has read what it came for. */
class RolledBack extends Error {}

/**
 * Throws unless every row of `hosting.tenants` in the database behind `tenantSql` lets it go:
 * `moved`; `restored` in a restored copy; `active` for a deleted customer, whose row the deletion
 * keeps: no row in `platform.tenants` and none left in schema `tenant` there.
 *
 * The forced policy of that table binds its owner too, who would see no row and count none, so it
 * is read in a transaction that lifts the force and is always rolled back.
 */
async function requireNoTenants(
  sql: postgres.Sql,
  tenantSql: postgres.Sql,
  id: string,
  kind: string,
): Promise<void> {
  const kept = new Map<string, number>();
  const keep = (what: string) => kept.set(what, (kept.get(what) ?? 0) + 1);
  const look = async (tx: postgres.TransactionSql): Promise<never> => {
    await tx.unsafe(`set local lock_timeout = '10s'`);
    await tx.unsafe('alter table hosting.tenants no force row level security');
    // A policy that hid a row all the same would now be an error.
    await tx.unsafe('set local row_security = off');
    const tenants = await tx.unsafe('select tenant_id::text as id, state from hosting.tenants');
    await tx.unsafe('set local row_security = on');
    const tables = await tx.unsafe(
      `select relname::text as name from pg_catalog.pg_class
        where relnamespace = pg_catalog.to_regnamespace('tenant')
          and relkind in ('r', 'p') and not relispartition order by 1`,
    );
    const anyRow = tables.map(
      ({ name }) => `exists (select 1 from tenant.${quoteIdent(name)} where tenant_id = $1::uuid)`,
    );
    for (const { id: tenantId, state } of tenants) {
      if (state === 'moved' || (state === 'restored' && kind === 'restore')) continue;
      if (state !== 'active') {
        keep(state);
        continue;
      }
      const [customer] = await sql.unsafe('select 1 from platform.tenants where id = $1::uuid', [
        tenantId,
      ]);
      if (customer) {
        keep(state);
        continue;
      }
      await tx.unsafe(`select pg_catalog.set_config('app.tenant_id', $1, true)`, [tenantId]);
      const [left] = await tx.unsafe(
        `select $1::uuid is null or ${anyRow.join(' or ') || 'false'} as held`,
        [tenantId],
      );
      if (left?.held !== false) keep('active (deleted, with rows left)');
    }
    throw new RolledBack();
  };
  await tenantSql.begin(look).catch((error: unknown) => {
    if (!(error instanceof RolledBack)) throw error;
  });
  if (kept.size === 0) return;
  const states = [...kept].map(([state, count]) => `${count} ${state}`).join(', ');
  throw new CreateDatabaseError(
    `database ${id} still holds tenants (${states}); nothing was dropped`,
  );
}

/**
 * The reference of what the host is to drop, once it is proven to be the database behind
 * `tenantSql`: the credential and the reference can each be edited, and another platform's database
 * can say the same id. A lock taken there is looked for as the owner of what the host would drop.
 */
async function requireSameAtHost(
  tenantSql: postgres.Sql,
  row: RegistryRow,
  id: string,
  adapter: HostAdapter,
  inProject: RemoveDatabaseDeps['inProject'],
): Promise<ProviderRef> {
  // Nothing is dropped at a host without it.
  if (!adapter.find) return row.providerRef;
  const found = await adapter.find({ id, providerRef: row.providerRef });
  let same: string | undefined;
  let others: string[] = [];
  if (found) {
    const key = [randomInt(2 ** 31), randomInt(2 ** 31)];
    await tenantSql.unsafe('select pg_catalog.pg_advisory_lock($1::int, $2::int)', key);
    const owner = connect(found.ownerUrl);
    try {
      const [held] = await owner.unsafe(
        `select d.datname::text as name from pg_catalog.pg_locks l
           join pg_catalog.pg_database d on d.oid = l.database
          where l.locktype = 'advisory' and l.objsubid = 2 and l.granted
            and l.classid::bigint = $1::bigint and l.objid::bigint = $2::bigint
            and d.datname = pg_catalog.current_database()`,
        key,
      );
      same = held?.name;
      if (same !== undefined) others = await databasesInUse(owner, found.ownerUrl, inProject);
    } finally {
      await owner.end({ timeout: 5 });
    }
  }
  if (!found || same === undefined) {
    throw new CreateDatabaseError(
      `the database reached for ${id} is not the one the host ${row.host} would drop; nothing was dropped`,
    );
  }
  if (others.some((name) => name !== same)) {
    throw new CreateDatabaseError(
      `the host ${row.host} would drop another database in use together with ${id}; nothing was dropped`,
    );
  }
  return found.providerRef;
}

/**
 * The same for a creation that stopped before its credentials were stored, so the database cannot
 * be reached with one: what the host holds under this id may be another platform's, found by its
 * name and then refused by `makeRoles`. It is looked into as its owner. Empty: nothing to drop.
 */
async function requireUnused(
  row: RegistryRow,
  id: string,
  adapter: HostAdapter,
  inProject: RemoveDatabaseDeps['inProject'],
): Promise<ProviderRef> {
  const { host, providerRef } = row;
  // Without a reference the host `local` made nothing, or refused another owner's database.
  if (host === 'local' && providerRef.database === undefined) return {};
  if (!adapter.find) return providerRef;
  const refusal = (why: string) =>
    new CreateDatabaseError(
      `what the host ${host} holds for database ${id} ${why}: this may be another platform's ` +
        `database; nothing was dropped, remove it at the host ${host} by hand if it is not`,
    );
  let inUse: string[];
  let found: Awaited<ReturnType<NonNullable<HostAdapter['find']>>>;
  try {
    found = await adapter.find({ id, providerRef });
    if (!found) return {};
    const owner = connect(found.ownerUrl);
    try {
      inUse = await databasesInUse(owner, found.ownerUrl, inProject);
    } finally {
      await owner.end({ timeout: 5 });
    }
  } catch (error) {
    // A lost lock, a missing key and a project of another name say it themselves.
    if (error instanceof CreateDatabaseError) throw error;
    if (error instanceof HostError && error.code !== 'failed') throw error;
    const status = error instanceof HostError ? error.status : undefined;
    const code = status === undefined ? codeSuffix(error) : ` (HTTP status ${status})`;
    throw refusal(`cannot be looked into${code}`);
  }
  if (inUse.length > 0) throw refusal('is in use');
  return found.providerRef;
}

/** Every look before a drop. Answers the reference of what the host is to drop; empty: nothing. */
async function lookBeforeDrop(
  sql: postgres.Sql,
  row: RegistryRow,
  id: string,
  env: Env,
  adapter: HostAdapter,
  inProject: RemoveDatabaseDeps['inProject'],
): Promise<ProviderRef> {
  const [version] = await sql.unsafe(
    'select 1 from platform.database_versions where database_id = $1',
    [id],
  );
  const neverMigrated = !version && !namedByEnvironment(id, env);
  // Not `databaseUrl`, which answers an opened credential from a cache.
  const url =
    environmentUrl(id, 'migrator', env) ??
    (await openCredential(sql, { id, role: 'migrator' }, loadSecretKeys(env)));
  if (url === null) {
    if (neverMigrated) return await requireUnused(row, id, adapter, inProject);
    throw new CreateDatabaseError(
      `database ${id} has no migrator credential, so it cannot be looked at; nothing was dropped`,
    );
  }
  const tenantSql = connect(url);
  try {
    const { databaseId } = await readDatabaseIdentity(tenantSql);
    if (databaseId === null && neverMigrated) {
      if (await holdsSchema(tenantSql, SCHEMAS_IN_USE)) {
        throw new CreateDatabaseError(
          `the creation of database ${id} stopped during its migrations; finish it first`,
        );
      }
    } else if (databaseId !== id) {
      throw new CreateDatabaseError(
        `the database reached for ${id} ${databaseId === null ? 'holds no id of its own' : 'says it is another one'}; nothing was dropped`,
      );
    } else {
      if (await holdsSchema(tenantSql, ['platform'])) {
        throw new CreateDatabaseError(
          `the database reached for ${id} is a platform database too; nothing was dropped`,
        );
      }
      await requireNoTenants(sql, tenantSql, id, row.kind);
    }
    return await requireSameAtHost(tenantSql, row, id, adapter, inProject);
  } finally {
    await tenantSql.end({ timeout: 5 });
  }
}

/** Whether the host dropped what `providerRef` names; an empty reference names nothing. */
async function dropAtHost(
  adapter: HostAdapter,
  id: string,
  providerRef: ProviderRef,
): Promise<boolean> {
  if (Object.keys(providerRef).length === 0) return false;
  try {
    await adapter.remove({ id, providerRef });
    return true;
  } catch (error) {
    if (error instanceof HostError && error.code === 'not_removable') return false;
    throw error;
  }
}

/**
 * Drops the `retired` database `opts.id` at its host and deletes its credentials and its versions
 * row; its registry row stays `retired`, because an id is never used twice. Refused while it can
 * serve anybody. The mark `removing` is stored between the looks and the drop: a run that finds it
 * goes on with the drop, since a database that is gone cannot be looked at again. `setDatabase`
 * refuses a marked row every other state, host and reference, so the looks still hold for it.
 */
export async function removeDatabase(
  opts: RemoveDatabaseOptions,
  deps: RemoveDatabaseDeps = {},
): Promise<RemoveDatabaseResult> {
  const { id } = opts;
  checkDatabaseId(id);
  if (opts.confirm !== id) {
    throw new CreateDatabaseError(`the confirmation is not the id ${id}; nothing was dropped`);
  }
  const env = registryEnv(undefined, opts.env);
  const waiting = () => deps.log?.(`another run for database ${id} is under way; waiting for it`);

  return await exclusively(id, env, waiting, async (run) => {
    const { sql, holdsLock } = run;
    await requireVersionsTable(sql);
    const row = await readRow(sql, id);
    if (!row) throw new CreateDatabaseError(`no database ${id} in the registry`);
    if (row.state !== 'retired') {
      throw new CreateDatabaseError(
        `database ${id} is ${row.state}; only a retired database is removed`,
      );
    }
    const [tenant] = await sql.unsafe(
      'select 1 from platform.tenants where database_id = $1 limit 1',
      [id],
    );
    if (tenant) {
      throw new CreateDatabaseError(`database ${id} still serves tenants; nothing was dropped`);
    }
    const adapter = (deps.hostFor ?? hostFor)(row.host, { env, beforeCall: holdsLock });

    let { removing, ...toDrop } = row.providerRef;
    if (removing !== 'true') {
      run.doing = `database ${id} could not be looked at, so nothing was dropped`;
      toDrop = await lookBeforeDrop(sql, row, id, env, adapter, deps.inProject);
      run.doing = REGISTRY_FAILED;
      await holdsLock();
      const marked = await sql.unsafe(
        `update platform.databases set provider_ref = $2::jsonb, updated_at = now()
          where id = $1 and state = 'retired' and host = $3
            and not exists (select 1 from platform.tenants where database_id = $1)
          returning id`,
        [id, { ...toDrop, removing: 'true' }, row.host],
      );
      if (marked.length === 0) {
        throw new CreateDatabaseError(
          `the row of database ${id} was changed during the run; nothing was dropped`,
        );
      }
    }

    run.doing = `database ${id} could not be removed at its host`;
    await holdsLock();
    const hostRemoved = await dropAtHost(adapter, id, toDrop);

    run.doing = `the rows of database ${id} could not be deleted`;
    await holdsLock();
    await sql.begin(async (tx) => {
      await tx.unsafe('delete from platform.database_credentials where database_id = $1', [id]);
      await tx.unsafe('delete from platform.database_versions where database_id = $1', [id]);
      await tx.unsafe(
        `update platform.databases set provider_ref = '{}'::jsonb, updated_at = now() where id = $1`,
        [id],
      );
    });
    forgetCredentials(id, env);
    return { id, hostRemoved };
  });
}
