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
  readRolesMark,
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
import { OPEN } from './move-schedule.ts';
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
import { type KeyRings, loadKeyRings, loadSecretKeys, ringOf, ringVariable } from './seal.ts';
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
  /** Tests only: as for `removeDatabase`. */
  inProject?(database: string): boolean;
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
/** The advisory lock of a creation that makes the roles of the server `<host>:<port>`. */
const serverLockOf = (server: string | null): string => `erp:db-create-server:${server}`;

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
  /** What a finished removal left (migration 3016): the reference of what it removed. */
  removedRef: ProviderRef | null;
}

async function readRow(sql: postgres.Sql, id: string): Promise<RegistryRow | null> {
  const [row] = await sql.unsafe(
    `select kind, region, host, state, provider_ref as "providerRef", removed_ref as "removedRef"
       from platform.databases where id = $1`,
    [id],
  );
  return row ? (row as unknown as RegistryRow) : null;
}

/**
 * The mark of the login roles made for the row `id` of this platform: the id and when its row was
 * made, to the microsecond, which no other platform's row of the same id shares. It never changes and
 * goes with a copy of the platform database, so nothing has to be stored for it.
 */
async function markOf(sql: postgres.Sql, id: string): Promise<string> {
  const [row] = await sql.unsafe(
    `select (extract(epoch from created_at) * 1000000)::bigint::text as made
       from platform.databases where id = $1`,
    [id],
  );
  if (!row) throw new CreateDatabaseError(`no database ${id} in the registry`);
  return `erp:${id}:${row.made}`;
}

/** Migration 3010 brings the table the stage `migrated` writes to, 3016 the note of a removal. */
async function requirePlatform(sql: postgres.Sql): Promise<void> {
  const [has] = await sql.unsafe(
    `select pg_catalog.to_regclass('platform.database_versions') is not null as versions,
            exists (select 1 from pg_catalog.pg_attribute
                     where attrelid = pg_catalog.to_regclass('platform.databases')
                       and attname = 'removed_ref') as removals`,
  );
  const lacks = !has?.versions ? '3010' : !has.removals ? '3016' : null;
  if (lacks === null) return;
  throw new CreateDatabaseError(
    `the platform database lacks migration ${lacks}; run pnpm db:migrate first`,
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
 * with the keys of its role. A role without a credential is not in the map.
 */
async function readStored(
  sql: postgres.Sql,
  id: string,
  roles: readonly DatabaseRole[],
  rings: KeyRings,
): Promise<Map<string, string | null>> {
  const stored = new Map<string, string | null>();
  for (const { credential: role } of roles) {
    try {
      const url = await openCredential(sql, { id, role }, rings);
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
  rings: KeyRings,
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
      urls.push(await openCredential(sql, { id: String(other), role: 'migrator' }, rings));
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

/** Whether it is the role of the job queue, whose credential has a key ring of its own (TS6BS14d). */
const isQueue = (role: DatabaseRole): boolean => role.credential === 'dispatch';

/** What the operator does about its credential, which a creation left out; `local`: on this machine. */
function unstoredLine(id: string, role: DatabaseRole, local: boolean): string {
  const command = 'pnpm db:databases';
  return (
    `no ${role.credential} credential is stored, so database ${id} has no background work and the ` +
    'critical alert worker_down names it, until one of two things is done, before the database is ' +
    `opened to tenants${local ? '' : ` (first, as the owner: alter role ${role.name} password '...', which was shown to nobody)`}: ` +
    `set ${ringVariable(role.credential)} at both job workers and here, then ` +
    `${command} set-credential --id ${id} --role ${role.credential}, then ` +
    `${command} set --id ${id} --state active; or put its URL into the environment as ` +
    `DISPATCH_TENANT_DATABASE_URL_${id.toUpperCase()}, in the staff project and at the workers, and ` +
    'in the client project while its cron stands in for them (docs/RUNBOOK.md, "Run the job workers")'
  );
}

/** The passwords of the local server's roles by role name, as `pnpm db:setup` set them. */
function localPasswords(): Map<string, string> {
  const urls = Object.values(localDbEnv('dev')).map((url) => new URL(url ?? ''));
  return new Map(urls.map((url) => [url.username, url.password]));
}

/**
 * Stage 3 on the server of `ownerUrl`: brings it to `roles` and answers, by role name, the
 * passwords whose credentials are to be stored. A stored credential that opens keeps its password,
 * and so does a role that exists and whose credential this run leaves out.
 * `ready` is the last look before a password is set.
 *
 * The host `neon` finds a project by its name, and that can be one of another platform with the
 * same id, whose database has the same name and owner (no `server_in_use`). A run migrates only
 * after its credentials are stored, so a migrated database without one is not this registry's. That
 * is looked at here and again in the transaction that sets the passwords, which also leaves `mark`
 * there and refuses roles with another one: those of a creation that broke off before its migrations.
 *
 * Whether the server serves already is told by its address and by what the migrator owns there; both
 * miss a server under another name whose database belongs to the host's owner role. So before a role
 * that exists gets a new password, the server's other databases are looked into (finding F9).
 */
async function makeRoles(
  id: string,
  ownerUrl: string,
  roles: readonly DatabaseRole[],
  stored: ReadonlyMap<string, string | null>,
  local: boolean,
  leftOut: (role: DatabaseRole) => boolean,
  ready: () => Promise<void>,
  inProject: CreateDatabaseDeps['inProject'],
  mark: string,
): Promise<Map<string, string>> {
  const inUseAlready =
    `the database found for ${id} is in use already, and no credential of it is stored here: ` +
    'it can belong to another platform; no password was changed';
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
      throw new CreateDatabaseError(inUseAlready);
    }
    const existing = new Set(server?.roles as string[]);
    const passwords = new Map<string, string>();
    const kept = local ? localPasswords() : new Map<string, string>();
    if (!local) {
      for (const role of roles) {
        const url = stored.get(role.credential);
        if (url && existing.has(role.name)) continue;
        // Its password is stored nowhere; the owner may have given it one since.
        if (leftOut(role) && existing.has(role.name)) continue;
        // A role that is gone gets the password its credential holds.
        passwords.set(role.name, (url && passwordsOf(url).at(-1)) || newRolePassword());
      }
    }
    const database = decodeURIComponent(new URL(ownerUrl).pathname.slice(1));
    if ([...passwords.keys()].some((name) => existing.has(name))) {
      const inUse = await databasesInUse(owner, ownerUrl, inProject);
      if (inUse.some((name) => name !== database)) {
        throw new CreateDatabaseError(
          `the server of database ${id} already holds another database in use, whose logins new ` +
            'passwords would lock out; each database needs a server of its own',
        );
      }
    }
    await ready();
    const result = await ensureDatabaseRoles(owner, {
      database,
      roles,
      // No password is set on this machine, whose roles every database here shares.
      ...(local ? {} : { mark, unused: stored.size === 0 }),
      password: (role) => passwords.get(role.name) ?? null,
    });
    const toStore = new Map<string, string>();
    for (const name of [...result.created, ...result.passwordSet, ...result.kept]) {
      const password = passwords.get(name) ?? kept.get(name);
      if (password !== undefined) toStore.set(name, password);
    }
    return toStore;
  } catch (error) {
    if (error instanceof DatabaseRolesError && error.code === 'in_use') {
      throw new CreateDatabaseError(inUseAlready);
    }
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
    let said = false;
    // Called after each try: the caller is told once.
    const onBusy = async (): Promise<void> => {
      if (!said) onWait();
      said = true;
    };
    return await withTryLock(platform, lockOf(id), locked, undefined, onBusy);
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

    await requirePlatform(sql);
    const row = await readRow(sql, id);
    checkRow(row, opts, warn);
    if (row?.state === 'active') return { id, already: true, skippedRoles: [] };

    if (standbyRefusal(opts.env ?? process.env)) throw new CreateDatabaseError(STANDBY_REFUSED);
    // `registryEnv` of a local target answers URLs and what it carries, the queue's ring not among it.
    const QUEUE_RING = ringVariable('dispatch');
    const caller = opts.env ?? process.env;
    const rings = loadKeyRings({ ...env, [QUEUE_RING]: caller[QUEUE_RING] });
    if (rings.keys.length === 0) throw new CreateDatabaseError('DATABASE_SECRET_KEYS is not set');
    const withQueue = ringOf('dispatch', rings).length > 0;
    const leftOut = (role: DatabaseRole) => isQueue(role) && !withQueue;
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
    const stored = await readStored(sql, id, roles, rings);
    if (!withQueue && stored.has('dispatch')) {
      // Neither replaced nor left behind with another password: the look before `active` opens it.
      throw new CreateDatabaseError(
        `the dispatch credential of ${id} cannot be opened: ${QUEUE_RING} is not set`,
      );
    }
    // Stages 2 to 4 repeat without harm, and they need the owner. Of a database made by hand only
    // the operator has its URL; once the credentials are stored the run goes on without it, also
    // without that of `dispatch`, which an earlier run may have left out.
    const stands = roles.every((role) =>
      stored.has(role.credential)
        ? stored.get(role.credential) !== null
        : !role.required || isQueue(role),
    );
    const known = stored.get('migrator');
    let onThisMachine = typeof known === 'string' && isLocal(known);
    const withoutOwner = host === 'postgres' && !opts.ownerUrl && stands;
    // From this look until the credentials are stored nobody else makes roles on that server: the
    // next look finds it by the stored credential. Refused, not made to wait: it is taken by then.
    const servers = new Set<string>();
    const claimServer = async (url: string) => {
      if (isLocal(url)) return;
      const lock = serverLockOf(serverOf(url));
      if (!servers.has(lock)) {
        const [held] = await sql.unsafe(
          'select pg_catalog.pg_try_advisory_lock(pg_catalog.hashtextextended($1, 0)) as ok',
          [lock],
        );
        if (held?.ok !== true) {
          throw new CreateDatabaseError(
            `another creation is under way on the server of database ${id}; each database needs a ` +
              'server of its own, and no password was changed',
          );
        }
        servers.add(lock);
      }
      await refuseUsedServer(sql, id, url, env, rings);
    };
    if (host === 'postgres' && !withoutOwner) {
      await claimServer(parseOwnerUrl(opts.ownerUrl).href);
    }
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
      await claimServer(made.ownerUrl);
      const local = isLocal(made.ownerUrl);
      onThisMachine = local;
      const passwords = await makeRoles(
        id,
        made.ownerUrl,
        roles,
        stored,
        local,
        leftOut,
        holdsLock,
        deps.inProject,
        await markOf(sql, id),
      );
      await done('roles');

      run.doing = `the credentials of database ${id} could not be stored`;
      await holdsLock();
      await sql.begin(async (tx) => {
        for (const role of roles) {
          const password = passwords.get(role.name);
          if (password === undefined || leftOut(role)) continue;
          const url = credentialUrl(made, role, password);
          await setCredential(tx, { id, role: role.credential }, url, rings);
          credentials.add(role.credential);
        }
      });
      forgetCredentials(id, env);
      for (const lock of servers) {
        await sql.unsafe(
          'select pg_catalog.pg_advisory_unlock(pg_catalog.hashtextextended($1, 0))',
          [lock],
        );
      }
    }
    // Made, and without a stored credential: not a role this database does without.
    const unstored = roles.filter((role) => isQueue(role) && !credentials.has(role.credential));
    for (const role of unstored) warn(unstoredLine(id, role, onThisMachine));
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
    const gate = { vars: env, ...rings, secrets: [] };
    await requireMigrated(sql, id, gate);
    await requireSafeRoles(sql, id, gate);
    await done('safe');

    run.doing = `database ${id} could not be opened`;
    await holdsLock();
    await setDatabase(sql, { id, state: 'active' }, gate, 'preparing');
    await done('active');
    const skipped = roles.filter(
      (role) => !credentials.has(role.credential) && !unstored.includes(role),
    );
    return { id, already: false, skippedRoles: skipped.map((role) => role.name) };
  });
}

export interface RemoveDatabaseOptions {
  id: string;
  /** The id once more. */
  confirm: string;
  /**
   * The operator's word that the project of this id was deleted at the host by hand: the id of the
   * project as `provider_ref` holds it. Believed only when the host shows no such project.
   */
  projectGone?: string;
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
  /** Tests only: other login roles than `DATABASE_ROLES`. */
  roles?: readonly DatabaseRole[];
}

export interface RemoveDatabaseResult {
  id: string;
  /**
   * False: nothing was dropped, because the host holds none (any more), because it was made by hand
   * (host `postgres`) and is removed by hand there, or because it was removed by an earlier run.
   */
  hostRemoved: boolean;
}

/**
 * A refusal after a look that was made: what the host holds is not to be dropped. Any other error
 * of a look says that it could not be made.
 */
class NotToBeDropped extends CreateDatabaseError {}

const isCertain = (error: unknown): boolean =>
  error instanceof NotToBeDropped || (error instanceof HostError && error.code === 'mismatch');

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
 * keeps: no row in `platform.tenants` and none left in schema `tenant` there. A tenant with rows in
 * schema `tenant` and none in `hosting.tenants` does not let it go either. What is left there of a
 * tenant that moved away goes with the database, once its move has ended (`removeDatabase`).
 *
 * The forced policies of these tables bind their owner too, who would see no row and count none, so
 * they are read in a transaction that lifts the force and is always rolled back.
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
    const tables = await tx.unsafe(
      `select relname::text as name from pg_catalog.pg_class
        where relnamespace = pg_catalog.to_regnamespace('tenant')
          and relkind in ('r', 'p') and not relispartition order by 1`,
    );
    const names = tables.map(({ name }) => `tenant.${quoteIdent(name)}`);
    await tx.unsafe(
      ['hosting.tenants', ...names]
        .map((name) => `alter table ${name} no force row level security;`)
        .join('\n'),
    );
    // A policy that hid a row all the same would now be an error.
    await tx.unsafe('set local row_security = off');
    const tenants = await tx.unsafe('select tenant_id::text as id, state from hosting.tenants');
    const holders = new Set<string>();
    for (const name of names) {
      for (const { id: holder } of await tx.unsafe(tenantsIn(name))) holders.add(String(holder));
    }
    for (const { id: tenantId, state } of tenants) {
      const leaves = holders.delete(tenantId);
      if (state === 'moved' || (state === 'restored' && kind === 'restore')) continue;
      if (state !== 'active') {
        keep(state);
        continue;
      }
      const [customer] = await sql.unsafe('select 1 from platform.tenants where id = $1::uuid', [
        tenantId,
      ]);
      if (customer) keep(state);
      else if (leaves) keep('active (deleted, with rows left)');
    }
    if (holders.size > 0) kept.set('without a row in hosting.tenants', holders.size);
    throw new RolledBack();
  };
  await tenantSql.begin(look).catch((error: unknown) => {
    if (!(error instanceof RolledBack)) throw error;
  });
  if (kept.size === 0) return;
  const states = [...kept].map(([state, count]) => `${count} ${state}`).join(', ');
  throw new NotToBeDropped(`database ${id} still holds tenants (${states}); nothing was dropped`);
}

/**
 * The tenants with a row in `table`, each once. One step per tenant along the index of the primary
 * key, which starts with `tenant_id`: a tenant that moved away can have left millions of rows.
 */
const tenantsIn = (table: string): string =>
  `with recursive found (id) as (
     (select tenant_id from ${table} order by tenant_id limit 1)
     union all
     select (select t.tenant_id from ${table} t where t.tenant_id > f.id order by t.tenant_id limit 1)
       from found f where f.id is not null
   )
   select id::text as id from found where id is not null`;

/**
 * The host shows no project of the stored id. A key of another account may be answered the same, so
 * that alone ends nothing (finding F23).
 */
const unseen = (id: string, host: string, projectId: string, answer = ''): CreateDatabaseError =>
  new CreateDatabaseError(
    `the host ${host} shows no project ${projectId} for database ${id}, which it may also answer a ` +
      `key of another account${answer}; nothing was changed. Run this with the key of the account that ` +
      `holds the project or, when it was deleted by hand, with --project-gone ${projectId}`,
  );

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
  if (!found && row.providerRef.projectId !== undefined) {
    throw unseen(id, row.host, row.providerRef.projectId);
  }
  if (!found || same === undefined) {
    throw new NotToBeDropped(
      `the database reached for ${id} is not the one the host ${row.host} would drop; nothing was dropped`,
    );
  }
  if (others.some((name) => name !== same)) {
    throw new NotToBeDropped(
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
  sql: postgres.Sql,
  row: RegistryRow,
  id: string,
  adapter: HostAdapter,
  { inProject, roles = DATABASE_ROLES }: RemoveDatabaseDeps,
): Promise<ProviderRef> {
  const { host, providerRef } = row;
  // Without a reference the host `local` made nothing, or refused another owner's database.
  if (host === 'local' && providerRef.database === undefined) return {};
  if (!adapter.find) return providerRef;
  const refusal = (why: string, Refusal = CreateDatabaseError) =>
    new Refusal(
      `what the host ${host} holds for database ${id} ${why}: this may be another platform's ` +
        `database; nothing was dropped, remove it at the host ${host} by hand if it is not`,
    );
  const own = await markOf(sql, id);
  const owning = roles.find((role) => role.ownsDatabase)?.name ?? '';
  let inUse: string[];
  let mark: string | null;
  let found: Awaited<ReturnType<NonNullable<HostAdapter['find']>>>;
  try {
    found = await adapter.find({ id, providerRef });
    if (!found) {
      if (providerRef.projectId !== undefined) throw unseen(id, host, providerRef.projectId);
      return {};
    }
    const owner = connect(found.ownerUrl);
    try {
      inUse = await databasesInUse(owner, found.ownerUrl, inProject);
      mark = await readRolesMark(owner, owning);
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
  if (inUse.length > 0) throw refusal('is in use', NotToBeDropped);
  if (mark !== null && mark !== own) {
    throw refusal('carries the mark of another row', NotToBeDropped);
  }
  return found.providerRef;
}

/**
 * Every look before a drop. Answers the reference of what the host is to drop; empty: nothing.
 * `marked`: an earlier run made them, and the host still shows what it was about to drop.
 */
async function lookBeforeDrop(
  sql: postgres.Sql,
  row: RegistryRow,
  id: string,
  env: Env,
  adapter: HostAdapter,
  deps: RemoveDatabaseDeps,
  marked: boolean,
): Promise<ProviderRef> {
  const [version] = await sql.unsafe(
    'select 1 from platform.database_versions where database_id = $1',
    [id],
  );
  const neverMigrated = !version && !namedByEnvironment(id, env);
  /** Of a marked row: it cannot be looked into by its credential. Both ways on are named. */
  const unreachable = (why: string): CreateDatabaseError => {
    const { projectId } = row.providerRef;
    const [what, again] = projectId
      ? [`project ${projectId}`, ` with --project-gone ${projectId}`]
      : ['database', ''];
    return new CreateDatabaseError(
      `the migrator credential of database ${id} ${why}, and the host ${row.host} still holds it; ` +
        'nothing was dropped. Store the credential again with pnpm db:databases set-credential, or ' +
        `remove the ${what} at its host by hand, and run this again${again}`,
    );
  };
  let url: string | null;
  try {
    // Not `databaseUrl`, which answers an opened credential from a cache.
    url =
      environmentUrl(id, 'migrator', env) ??
      (await openCredential(sql, { id, role: 'migrator' }, loadSecretKeys(env)));
  } catch (error) {
    if (!marked || !(error instanceof DatabasesError) || !env.DATABASE_SECRET_KEYS) throw error;
    throw unreachable('does not open with the keys');
  }
  if (url === null) {
    if (neverMigrated) return await requireUnused(sql, row, id, adapter, deps);
    if (marked) throw unreachable('is missing');
    throw new CreateDatabaseError(
      `database ${id} has no migrator credential, so it cannot be looked at; nothing was dropped`,
    );
  }
  const tenantSql = connect(url);
  try {
    const { databaseId } = await readDatabaseIdentity(tenantSql).catch(async (error: unknown) => {
      if (!marked) throw error;
      // Another platform that adopted the project of a creation that broke off gave its roles new
      // passwords: then its owner sees that it is in use, for certain.
      if (neverMigrated) await requireUnused(sql, row, id, adapter, deps);
      throw unreachable(`does not reach it${codeSuffix(error)}`);
    });
    if (databaseId === null && neverMigrated) {
      if (await holdsSchema(tenantSql, SCHEMAS_IN_USE)) {
        throw new NotToBeDropped(
          `the creation of database ${id} stopped during its migrations; finish it first`,
        );
      }
    } else if (databaseId !== id) {
      throw new NotToBeDropped(
        `the database reached for ${id} ${databaseId === null ? 'holds no id of its own' : 'says it is another one'}; nothing was dropped`,
      );
    } else {
      if (await holdsSchema(tenantSql, ['platform'])) {
        throw new NotToBeDropped(
          `the database reached for ${id} is a platform database too; nothing was dropped`,
        );
      }
      await requireNoTenants(sql, tenantSql, id, row.kind);
    }
    return await requireSameAtHost(tenantSql, row, id, adapter, deps.inProject);
  } finally {
    await tenantSql.end({ timeout: 5 });
  }
}

/** What a login to `url` ends with: `open`, or the code of its error, '' for one without. */
async function loginAnswer(url: string): Promise<string> {
  let sql: postgres.Sql | undefined;
  try {
    sql = connect(url);
    await sql.unsafe('select 1');
    return 'open';
  } catch (error) {
    return codeSuffix(error).replace(/[ ()]/g, '');
  } finally {
    await sql?.end({ timeout: 5 });
  }
}

/** The server knows no database of that name; of all answers the one a living database never gives. */
const NO_SUCH_DATABASE = '3D000';

/**
 * Throws unless the project of `row`, which the host does not show, is believed to be gone:
 *  * an earlier run of this removal asked for its deletion after its looks (`asked`), and every
 *    migrator URL of the database, where there is one, is answered `3D000`. No key of another
 *    account can bring that about. `28P01` comes from a server that is alive, and no answer at all
 *    can be the operator's own network. A creation that broke off before its credentials were stored
 *    rests on the note alone: no data of a tenant is in its project, and the project's id stays in
 *    `removed_ref`. A migrated database never does: the URL of the earlier run can have stood in
 *    that run's environment only;
 *  * or the operator says so (`word`), and no migrator URL opens a database.
 * Answers which of the two it was.
 */
async function requireGone(
  sql: postgres.Sql,
  row: RegistryRow,
  projectId: string,
  id: string,
  env: Env,
  asked: boolean,
  word: boolean,
): Promise<'asked' | 'word'> {
  if (!asked && !word) throw unseen(id, row.host, projectId);
  // The environment's URL and the stored one: either can lead to a database that still lives.
  const answers: string[] = [];
  const named = environmentUrl(id, 'migrator', env);
  if (named) answers.push(await loginAnswer(named));
  try {
    const stored = await openCredential(sql, { id, role: 'migrator' }, loadSecretKeys(env));
    if (stored !== null) answers.push(await loginAnswer(stored));
  } catch (error) {
    if (!(error instanceof DatabasesError) || !env.DATABASE_SECRET_KEYS) throw error;
    answers.push('unopened');
  }
  if (asked && answers.length === 0) {
    const [version] = await sql.unsafe(
      'select 1 from platform.database_versions where database_id = $1',
      [id],
    );
    if (version) answers.push('missing');
  }
  if (asked && answers.every((answer) => answer === NO_SUCH_DATABASE)) return 'asked';
  const open = answers.includes('open');
  if (word && !open) return 'word';
  if (word) {
    throw new CreateDatabaseError(
      `the migrator credential of database ${id} still opens a database, so its project is not taken as gone; nothing was changed`,
    );
  }
  const other = answers.find((answer) => answer !== NO_SUCH_DATABASE);
  if (other === 'missing') {
    const why = '; it was migrated, and no migrator credential of it is stored';
    throw unseen(id, row.host, projectId, why);
  }
  const said = open
    ? 'still opens a database'
    : other === 'unopened'
      ? 'does not open with the keys'
      : `is answered ${other || 'nothing'}, not ${NO_SUCH_DATABASE}`;
  throw unseen(id, row.host, projectId, `; its migrator credential ${said}`);
}

/** Whether the host dropped what `providerRef` names; an empty reference names nothing. */
async function dropAtHost(
  adapter: HostAdapter,
  id: string,
  providerRef: ProviderRef,
  beforeDelete: (projectId: string) => Promise<void>,
): Promise<boolean> {
  if (Object.keys(providerRef).length === 0) return false;
  try {
    await adapter.remove({ id, providerRef, beforeDelete });
    return true;
  } catch (error) {
    if (error instanceof HostError && error.code === 'not_removable') return false;
    throw error;
  }
}

/**
 * Drops the `retired` database `opts.id` at its host and deletes its credentials and its versions
 * row; its registry row stays `retired`, because an id is never used twice. Refused while it can
 * serve anybody, and while an open move of a tenant names it (finding TS6B-F45). What is dropped was
 * looked at in the same run, whatever an earlier one did:
 *
 *  * after the looks the mark `removing` is stored, and with it the reference of what the host is to
 *    drop. It lets a later run believe that a host which holds nothing any more dropped it, and no
 *    more: while the host still shows something, all looks are made again. In between another
 *    platform can have taken the project of a creation that broke off into use;
 *  * directly before a project is deleted, its id is stored as `deletionAsked` (`requireGone`);
 *  * a run that finds for certain that a marked row's database is not to be dropped takes both out,
 *    so that the row can be changed again. One that could not look leaves them;
 *  * the last transaction leaves the reference in `removed_ref`. A run that finds it asks the host for
 *    nothing: the name of the project may be another platform's by now. A removal that found
 *    nothing at all leaves none.
 *
 * The host `postgres` drops nothing, so a marked row there goes on without a look.
 */
export async function removeDatabase(
  opts: RemoveDatabaseOptions,
  deps: RemoveDatabaseDeps = {},
): Promise<RemoveDatabaseResult> {
  const { id, projectGone } = opts;
  checkDatabaseId(id);
  if (opts.confirm !== id) {
    throw new CreateDatabaseError(`the confirmation is not the id ${id}; nothing was dropped`);
  }
  const env = registryEnv(undefined, opts.env);
  const waiting = () => deps.log?.(`another run for database ${id} is under way; waiting for it`);

  return await exclusively(id, env, waiting, async (run) => {
    const { sql, holdsLock } = run;
    await requirePlatform(sql);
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
    // A target that is being filled, or the old copy of a tenant that moved away, before its cleaning.
    // No new move can name a `retired` database, and one that a move names is not retired (migration
    // 3032): this is for a row that was `retired` before that rule was there.
    const [moving] = await sql.unsafe(
      `select id::text as id, state from platform.tenant_moves
        where $1 in (from_database_id, to_database_id) and ${OPEN} order by id limit 1`,
      [id],
    );
    if (moving) {
      throw new CreateDatabaseError(
        `database ${id} belongs to the open move ${moving.id} (${moving.state}); nothing was dropped`,
      );
    }
    if (row.removedRef !== null) return { id, hostRemoved: false };

    const read = row.providerRef;
    const { removing, deletionAsked, ...providerRef } = read;
    const marked = removing === 'true';
    const { projectId } = providerRef;
    if (projectGone !== undefined && projectGone !== projectId) {
      throw new CreateDatabaseError(
        `the project given is not the one stored for database ${id}; nothing was changed`,
      );
    }
    const adapter = (deps.hostFor ?? hostFor)(row.host, { env, beforeCall: holdsLock });

    /** Changes the reference as this run read it; false when somebody changed the row since. */
    const writeRef = async (next: ProviderRef): Promise<boolean> => {
      await holdsLock();
      const written = await sql.unsafe(
        `update platform.databases set provider_ref = $2::jsonb, updated_at = now()
          where id = $1 and state = 'retired' and host = $3 and provider_ref = $4::jsonb
            and not exists (select 1 from platform.tenants where database_id = $1)
          returning id`,
        [id, next, row.host, read],
      );
      return written.length > 0;
    };

    /** What the host is to drop, or that it holds nothing any more. */
    const look = async (): Promise<{ toDrop: ProviderRef; gone?: 'asked' | 'word' | 'host' }> => {
      if (adapter.find && (marked || projectGone !== undefined)) {
        if (!(await adapter.find({ id, providerRef }))) {
          if (projectId === undefined) return { toDrop: providerRef, gone: 'host' };
          const asked = marked && deletionAsked === projectId;
          const word = projectGone !== undefined;
          const gone = await requireGone(sql, row, projectId, id, env, asked, word);
          return { toDrop: providerRef, gone };
        }
        if (projectGone !== undefined) {
          throw new CreateDatabaseError(
            `the project ${projectId} of database ${id} is still at the host ${row.host}; run this without --project-gone`,
          );
        }
      } else if (marked) return { toDrop: providerRef };
      const looked = { ...row, providerRef };
      return {
        toDrop: await lookBeforeDrop(sql, looked, id, env, adapter, deps, marked),
      };
    };

    run.doing = `database ${id} could not be looked at, so nothing was dropped`;
    const { toDrop, gone } = await look().catch(async (error: unknown) => {
      if (marked && isCertain(error)) {
        run.doing = REGISTRY_FAILED;
        await writeRef(providerRef);
      }
      throw error;
    });
    if (gone === 'word') {
      deps.log?.(
        `project ${projectId} is taken as gone on the word of the operator (--project-gone)`,
      );
    }
    run.doing = REGISTRY_FAILED;
    const marks: ProviderRef = { removing: 'true' };
    if (deletionAsked !== undefined && deletionAsked === toDrop.projectId) {
      marks.deletionAsked = deletionAsked;
    }
    if (!(await writeRef({ ...toDrop, ...marks }))) {
      throw new CreateDatabaseError(
        `the row of database ${id} was changed during the run; nothing was dropped`,
      );
    }

    run.doing = `database ${id} could not be removed at its host`;
    // Gone by an earlier run of this removal; a mark without a reference stands for nothing found.
    let hostRemoved = gone !== 'word' && Object.keys(providerRef).length > 0;
    if (gone === undefined) {
      await holdsLock();
      hostRemoved = await dropAtHost(adapter, id, toDrop, async (asked) => {
        await holdsLock();
        await sql.unsafe(
          `update platform.databases
              set provider_ref = provider_ref || pg_catalog.jsonb_build_object('deletionAsked', $2::text)
            where id = $1`,
          [id, asked],
        );
      });
    }

    run.doing = `the rows of database ${id} could not be deleted`;
    await holdsLock();
    await sql.begin(async (tx) => {
      const credentials = await tx.unsafe(
        'delete from platform.database_credentials where database_id = $1 returning role',
        [id],
      );
      const versions = await tx.unsafe(
        'delete from platform.database_versions where database_id = $1 returning applied',
        [id],
      );
      const removedRef = { ...providerRef, ...toDrop };
      const wasThere =
        Object.keys(removedRef).length > 0 || credentials.length > 0 || versions.length > 0;
      await tx.unsafe(
        `update platform.databases
            set provider_ref = '{}'::jsonb, removed_ref = $2::jsonb, updated_at = now()
          where id = $1`,
        [id, wasThere ? removedRef : null],
      );
    });
    forgetCredentials(id, env);
    return { id, hostRemoved };
  });
}
