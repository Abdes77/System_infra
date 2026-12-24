// A tenant database from nothing to `active` (docs/design/part-30.md 2.10; TS6BS10): its row, the
// empty database at its host, the login roles, their sealed credentials, the migrations, the look
// at the two app roles, and the state. Every stage first uses what an earlier run left, so a run
// that stopped anywhere is started again with the same id; a failed one is never cleaned up here.
// Two runs with one id take turns (an advisory lock on the platform database).
//
// Roles belong to a server, not to a database, so a server holds one tenant database: a new
// password on a server in use would take the first one offline. The exception is the local server
// (a loopback host), whose roles and passwords `pnpm db:setup` made: no password is ever set there.
//
// Owner code: `pnpm db:create` calls it by path, and nothing here is exported from the package
// entry. Every error is a fixed sentence with ids, role names and a code at most, without a cause:
// a `CreateDatabaseError`, or the like one of the part that failed (`HostError`,
// `DatabaseRolesError`, `DatabasesError`). What the caller's `onStage` throws passes unchanged.
import type postgres from 'postgres';
import type { DatabaseKind, DbRole } from './contract.ts';
import { DbEnvError, type Env, loadDbEnv, localDbEnv } from './env.ts';
import {
  checkDatabaseId,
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
import { connect, migrate, standbyRefusal, withTryLock } from './migrate.ts';
import { codeSuffix, registryEnv } from './migrate-targets.ts';
import { forgetCredential } from './registry.ts';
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
  host: string;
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
