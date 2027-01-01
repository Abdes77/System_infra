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
import { randomInt } from 'node:crypto';
import postgres from 'postgres';
import {
  type DatabaseHost,
  type DatabaseKind,
  type DatabaseState,
  UnsafeDbRoleError,
} from './contract.ts';
import { DbEnvError, type Env, loadDbEnv } from './env.ts';
import { LOOPBACK_HOSTS, plainHost } from './hosts/index.ts';
import {
  DATABASE_ROLES,
  type DatabaseRole,
  type LoginFacts,
  loginProblem,
  REPLICATOR_ROLE,
  readLogin,
} from './hosts/roles.ts';
import { JSON_TYPES } from './json-types.ts';
import {
  connect,
  defaultMigrationsDir,
  filesDigest,
  readDatabaseIdentity,
  readMigrationFiles,
} from './migrate.ts';
import { assertSafeDbRoleAt, unsafeRoleReason } from './role-safety.ts';
import {
  credentialAad,
  type KeyRings,
  openSecret,
  type RingKey,
  ringOf,
  ringVariable,
  sealSecret,
} from './seal.ts';
import { passwordsOf } from './url-scrub.ts';

type Queryable = postgres.Sql | postgres.TransactionSql;

/** The row of a credential: the registry id and the role without `erp_`, as `client`. */
export interface CredentialRef {
  id: string;
  role: string;
}

/** A credential the gate looks at: one of the registry, or with `standby` one of the standby's. */
interface Looked extends CredentialRef {
  standby?: boolean;
}

/** How a message names it. */
const nameOf = ({ id, role, standby }: Looked): string =>
  `the ${standby ? 'standby ' : ''}${role} credential of ${id}`;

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

const noKeys = (role: string): string => `${ringVariable(role)} is not set`;
const NO_KEYS = noKeys('client');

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

/**
 * What the gate needs beside the connection: the environment, both key rings (`dispatchKeys` only
 * for a database with a `dispatch` credential) and `secrets`, which collects the passwords it met.
 */
export interface GateContext extends KeyRings {
  vars: Env;
  secrets: string[];
  /** Tests only: other lines than `DATABASE_ROLES` to compare the logins with. */
  roles?: readonly DatabaseRole[];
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
  { vars, keys, secrets }: GateContext,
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
    refuseUrl(stored, `the migrator credential of ${id}`);
    url = stored;
  }
  rememberPasswords(url, secrets);
  return url;
}

/** Adds the password of `url`, as written and decoded, to `secrets` (the rule of url-scrub.ts). */
function rememberPasswords(url: string, secrets: string[]): void {
  secrets.push(...passwordsOf(url));
}

/** What a credential's URL may carry in its query. */
const URL_PARAMETERS = ['sslmode', 'channel_binding', 'connect_timeout'];
const NOT_VERIFIED = 'must have sslmode=verify-full, because its server is not this machine';

/**
 * Why `url` is no URL of a credential, as the end of a sentence, or null. The driver sends every
 * parameter it does not know to the server, where a `user` wins over the one before the `@`, and of
 * two `sslmode` it takes the last; with any mode but `verify-full` it takes every certificate.
 */
export function credentialUrlProblem(url: string): string | null {
  const parsed = new URL(url);
  const mode = parsed.searchParams.getAll('sslmode').at(-1);
  if (mode !== 'verify-full' && !LOOPBACK_HOSTS.has(plainHost(parsed))) return NOT_VERIFIED;
  const names = [...parsed.searchParams.keys()];
  if (names.some((n) => !URL_PARAMETERS.includes(n)) || new Set(names).size < names.length) {
    return 'may have no parameter but sslmode, channel_binding and connect_timeout, each once';
  }
  return null;
}

/**
 * `url` as the engine reads it, or null. Not `URL.canParse`, which Node 22 answers wrong for some
 * hosts once the call is optimised (`url-can-parse` of `pnpm check`).
 */
function parsedUrl(url: string): URL | null {
  try {
    return new URL(url);
  } catch {
    return null;
  }
}

/** `credentialUrlProblem` as a refusal; a text that is no URL is left to who connects with it. */
function refuseUrl(url: string, credential: string): void {
  if (parsedUrl(url) === null) return;
  const problem = credentialUrlProblem(url);
  if (problem !== null) throw new DatabasesError(`${credential} ${problem}`);
}

/**
 * The rule of a credential's URL for those of the standby of `id`, which stand in the registry after a
 * switch: when one is sealed (standby-registry.ts), and before it changes places. No login here, so a
 * text that is no URL is refused too. Throws `DatabasesError` naming the id, the role and the rule.
 */
export function requireStandbyUrls(id: string, urls: Iterable<readonly [string, string]>): void {
  for (const [role, url] of urls) {
    const credential = nameOf({ id, role, standby: true });
    if (parsedUrl(url) === null) throw new DatabasesError(`${credential} is not a database URL`);
    refuseUrl(url, credential);
  }
}

/** Runs `look` on a connection to `url` as the migrator of `id`; an error is one fixed sentence. */
async function asMigrator<T>(
  id: string,
  url: string,
  look: (tenantSql: postgres.Sql) => Promise<T>,
): Promise<T> {
  const tenantSql = connect(url);
  try {
    return await look(tenantSql);
  } catch (e) {
    if (e instanceof DatabasesError) throw e;
    const given = (e as { code?: unknown } | null)?.code;
    const code = typeof given === 'string' ? ` (${given})` : '';
    throw new DatabasesError(`database ${id} cannot be read as the migrator${code}`);
  } finally {
    await tenantSql.end({ timeout: 5 });
  }
}

/** Throws unless a database that was reached for `id` says so itself. */
function requireOwnId(id: string, databaseId: string | null): void {
  if (databaseId === null) {
    throw new DatabasesError(
      `database ${id} holds no id of its own yet; migrate it with its environment URL first`,
    );
  }
  if (databaseId !== id) {
    throw new DatabasesError(
      `the database reached for ${id} says it is ${databaseId}; migrate it under its own id first`,
    );
  }
}

/**
 * One half of the gate of a database that comes into service (design 2.11): the database, reached
 * as the migrator, must hold `hosting.settings.database_id` equal to `id` and every tenant
 * migration of this build, with the text it has here; and this build must be the platform's
 * (`requireRunningRelease`). Throws `DatabasesError` with the reason otherwise.
 */
export async function requireMigrated(sql: Queryable, id: string, ctx: GateContext): Promise<void> {
  const files = readMigrationFiles(defaultMigrationsDir, 'tenant');
  const url = await migratorUrl(sql, id, ctx);
  const changed = await asMigrator(id, url, async (tenantSql) => {
    const { databaseId, pendingTenantMigrations: pending } = await readDatabaseIdentity(tenantSql);
    requireOwnId(id, databaseId);
    if (pending.length > 0) {
      throw new DatabasesError(
        `database ${id} has ${pending.length} pending tenant migration(s); migrate it with its environment URL first`,
      );
    }
    const rows = await tenantSql.unsafe(
      `select name, checksum from meta.schema_migrations where kind = 'tenant'`,
    );
    const applied = new Map(rows.map((r) => [String(r.name), String(r.checksum)]));
    return files.filter((f) => applied.get(f.name) !== f.checksum).length;
  });
  if (changed > 0) {
    throw new DatabasesError(
      `database ${id} has ${changed} tenant migration(s) with another text than this checkout`,
    );
  }
  await requireRunningRelease(sql, id, files);
}

/**
 * Refuses a checkout older than the running release, which would open a database that is behind it:
 * a release leaves a `disabled` database out, and its own gate has run by then. The registry knows
 * how many files each database has, the last name and a digest (`platform.database_versions`): a
 * database that a release migrates must have no more of them than this checkout, and with as many
 * the same.
 */
async function requireRunningRelease(
  sql: Queryable,
  id: string,
  files: ReturnType<typeof readMigrationFiles>,
): Promise<void> {
  const [other] = await sql.unsafe(
    `select v.database_id as id
       from platform.database_versions v join platform.databases d on d.id = v.database_id
      where d.state in ('active', 'draining', 'preparing') and v.database_id <> $1
        and (v.applied > $2::int or (v.applied = $2::int and v.files_sha256 <> $3))
      order by v.applied desc, v.database_id limit 1`,
    [id, files.length, filesDigest(files)],
  );
  if (!other) return;
  throw new DatabasesError(
    `database ${other.id} has more or other tenant migrations than this checkout; use the checkout of the running release`,
  );
}

/** The roles that `assertSafeDbRoleAt` knows; they are looked at first, in this order. */
const APP_ROLES = ['client', 'admin'] as const;
const isAppRole = (role: string): role is (typeof APP_ROLES)[number] =>
  (APP_ROLES as readonly string[]).includes(role);

/** Two random numbers for an advisory lock no one else takes. */
type LockKey = [number, number];

/** Runs `look` while the migrator's connection holds a lock in the database it reaches. */
async function besideMigrator<T>(
  id: string,
  url: string,
  look: (key: LockKey) => Promise<T>,
): Promise<T> {
  return await asMigrator(id, url, async (tenantSql) => {
    const key: LockKey = [randomInt(2 ** 31), randomInt(2 ** 31)];
    await tenantSql.unsafe('select pg_catalog.pg_advisory_lock($1::int, $2::int)', key);
    return await look(key);
  });
}

/**
 * Whether `id` has a standby: a row in `platform.database_standbys` (migration 3105), whatever its
 * state. A `retired` one counts, because giving a standby up takes neither the replicator's credential
 * out of the registry nor the migrator out of `pg_signal_backend`.
 */
async function hasStandby(sql: Queryable, id: string): Promise<boolean> {
  // As `hasRegions`: a statement on a missing table would end the caller's transaction.
  const [table] = await sql.unsafe(
    `select pg_catalog.to_regclass('platform.database_standbys') is not null as present`,
  );
  if (table?.present !== true) return false;
  const rows = await sql.unsafe('select 1 from platform.database_standbys where database_id = $1', [
    id,
  ]);
  return rows.length > 0;
}

/** What the gate compares a login with. */
interface Allowed {
  /** Whether the database has a standby: only then `REPLICATOR_ROLE` and `withStandby` count. */
  standby: boolean;
  lines?: readonly DatabaseRole[] | undefined;
}

/**
 * How `login` differs from the line of `role` in `DATABASE_ROLES` (or from `REPLICATOR_ROLE`), as the
 * end of a sentence, or null. A role without a line may be nothing.
 */
function lineProblem(login: LoginFacts, role: string, { standby, lines }: Allowed): string | null {
  const line = [...(lines ?? DATABASE_ROLES), REPLICATOR_ROLE].find((l) => l.credential === role);
  const none = { bypassRls: false, memberOf: [] };
  const withStandby = loginProblem(login, line ?? none);
  const { bypassRls, memberOf } = line === REPLICATOR_ROLE ? none : (line ?? none);
  const problem = standby ? withStandby : loginProblem(login, { bypassRls, memberOf });
  if (problem === null) return null;
  const sentence =
    problem === 'member'
      ? 'logs in as a role that is a member of a role it must not be in'
      : 'logs in as a role with an attribute it must not have';
  return withStandby === null ? `${sentence} while the database has no standby` : sentence;
}

/**
 * Logs in with the credential `url` of `(id, role)`. Refuses a role that is not safe, one that is
 * not `erp_<role>` for the server itself (the URL's text does not decide it), and one that differs
 * from its line (`lineProblem`). Answers whether it reached the database in which `key` is locked:
 * an own id does not tell that, because the same id can be another platform's.
 */
async function checkLogin(
  ref: Looked,
  url: string,
  key: LockKey | null,
  allowed: Allowed,
): Promise<boolean> {
  const { role } = ref;
  const credential = nameOf(ref);
  const unchecked = `${credential} could not be checked`;
  // The driver takes a list of servers that is no URL here, so nothing could be said about it.
  if (parsedUrl(url) === null) throw new DatabasesError(unchecked);
  // Before anything is sent to a server whose certificate nobody would check.
  if (credentialUrlProblem(url) === NOT_VERIFIED) refuseUrl(url, credential);
  if (isAppRole(role)) {
    try {
      await assertSafeDbRoleAt(role, [url]);
    } catch (e) {
      throw new DatabasesError(
        e instanceof UnsafeDbRoleError
          ? `${credential} logs in as a role that is not safe (${e.reason})`
          : unchecked,
      );
    }
  }
  let sql: postgres.Sql | undefined;
  let login: LoginFacts;
  let here = true;
  try {
    // Not `connect`, which refuses a pooler: the app roles come through one.
    sql = postgres(url, { max: 1, connect_timeout: 30, onnotice: () => {}, types: JSON_TYPES });
    login = await readLogin(sql);
    if (key) {
      const [held] = await sql.unsafe(
        `select exists (
           select 1 from pg_catalog.pg_locks l
             join pg_catalog.pg_database d on d.oid = l.database
            where l.locktype = 'advisory' and l.objsubid = 2 and l.granted
              and l.classid::bigint = $1::bigint and l.objid::bigint = $2::bigint
              and d.datname = pg_catalog.current_database()) as here`,
        key,
      );
      here = held?.here === true;
    }
  } catch {
    throw new DatabasesError(unchecked);
  } finally {
    await sql?.end({ timeout: 5 });
  }
  if (login.user !== `erp_${role}` || login.sessionUser !== `erp_${role}`) {
    throw new DatabasesError(`${credential} logs in as a role that is not safe (not erp_${role})`);
  }
  refuseUrl(url, credential);
  const problem = lineProblem(login, role, allowed);
  if (problem !== null) throw new DatabasesError(`${credential} ${problem}`);
  return here;
}

const elsewhere = (ref: Looked): DatabasesError =>
  new DatabasesError(`${nameOf(ref)} reaches another database than its migrator credential`);

/** `checkLogin` for a migrator's credential, which must reach a database that says it is `id`. */
async function requireOwnLogin(ref: Looked, url: string, allowed: Allowed): Promise<void> {
  await checkLogin(ref, url, null, allowed);
  const { databaseId } = await asMigrator(ref.id, url, (tenantSql) =>
    readDatabaseIdentity(tenantSql),
  );
  requireOwnId(ref.id, databaseId);
}

/**
 * `checkLogin` for each of `refs`, none a migrator's, one after the other: each must reach the database
 * that `migrator` reaches. `urlOf` gives its URL when its turn comes, or null to pass over it.
 */
async function requireLoginsBeside(
  id: string,
  migrator: string,
  refs: readonly Looked[],
  urlOf: (ref: Looked) => Promise<string | null>,
  allowed: Allowed,
): Promise<void> {
  await besideMigrator(id, migrator, async (key) => {
    const astray: Looked[] = [];
    for (const ref of refs) {
      const url = await urlOf(ref);
      if (url !== null && !(await checkLogin(ref, url, key, allowed))) astray.push(ref);
    }
    // After all of them: which role a credential logs in as is said before where it leads.
    if (astray[0] !== undefined) throw elsewhere(astray[0]);
  });
}

/**
 * The other half of the gate (finding TS6A-F1): every stored credential of `id` but the migrator's
 * logs in as its own role, one that is safe (`checkLogin`), and reaches the database the migrator
 * reaches. The start-up check (role-safety.ts) looks at the client's and the admin's again, at those
 * of an idle dedicated database only once it is used. That of `dispatch` opens with its own ring, and without that
 * ring the database does not pass: the login that sees every tenant's jobs would be the one nobody
 * looked at. A role without a stored credential is not looked at: no process reaches the database
 * through the registry with it.
 */
export async function requireSafeRoles(
  sql: Queryable,
  id: string,
  ctx: GateContext,
): Promise<void> {
  const rows = await sql.unsafe(
    `select role from platform.database_credentials
      where database_id = $1 and role <> 'migrator' order by role`,
    [id],
  );
  const stored = rows.map((r) => String(r.role));
  if (stored.length === 0) return;
  const roles = [
    ...APP_ROLES.filter((role) => stored.includes(role)),
    ...stored.filter((role) => !isAppRole(role)),
  ];
  const urlOf = async (ref: CredentialRef): Promise<string | null> => {
    const url = await openCredential(sql, ref, ctx);
    if (url !== null) rememberPasswords(url, ctx.secrets);
    return url;
  };
  await requireLoginsBeside(
    id,
    await migratorUrl(sql, id, ctx),
    roles.map((role) => ({ id, role })),
    urlOf,
    { standby: await hasStandby(sql, id), lines: ctx.roles },
  );
}

/**
 * The gate for the credentials `urls` of the standby of `id`, by role, before they take the place of the
 * registry's (tools/standby/swap.mjs): each passes the look `replaceCredential` gives one of a database
 * in use, the migrator's first. The standby must be open: a closed one refuses the application roles,
 * and is asked about them beforehand with `standbyRoleProblems`.
 */
export async function requireStandbyLogins(
  id: string,
  urls: ReadonlyMap<string, string>,
): Promise<void> {
  requireStandbyUrls(id, urls);
  const refs = [...urls.keys()].map((role): Looked => ({ id, role, standby: true }));
  const migrator = urls.get('migrator');
  if (migrator === undefined) {
    throw new DatabasesError(`${nameOf({ id, role: 'migrator', standby: true })} is missing`);
  }
  const allowed = { standby: true };
  await requireOwnLogin({ id, role: 'migrator', standby: true }, migrator, allowed);
  await requireLoginsBeside(
    id,
    migrator,
    refs.filter((ref) => ref.role !== 'migrator'),
    async ({ role }) => urls.get(role) ?? null,
    allowed,
  );
}

/**
 * What the gate would say of the login roles of `roles` (`client`, ...) at a standby that still refuses
 * them, read from its catalog over `sql`, the migrator's connection there: `{ role, problem }` for
 * each that is wrong, `problem` the end of a sentence. Whom a login really is, and where it leads, only
 * the login tells (`requireStandbyLogins`).
 */
export async function standbyRoleProblems(
  sql: Queryable,
  roles: readonly string[],
): Promise<{ role: string; problem: string }[]> {
  const out: { role: string; problem: string }[] = [];
  for (const role of roles) {
    const login = await readLogin(sql, `erp_${role}`);
    if (!login) {
      out.push({ role, problem: 'logs in as a role that does not exist' });
      continue;
    }
    const reason = isAppRole(role) ? await unsafeRoleReason(sql, `erp_${role}`, role) : null;
    const problem =
      reason === null
        ? lineProblem(login, role, { standby: true })
        : `logs in as a role that is not safe (${reason})`;
    if (problem !== null) out.push({ role, problem });
  }
  return out;
}

/** The states whose databases serve tenants. */
const inUse = (state: string): boolean => state === 'active' || state === 'draining';

/** Whether `changes` bring a database in `state` into service, so that it has to pass the gate. */
function comesIntoService(state: string, changes: DatabaseChanges): boolean {
  if (changes.acceptsNew === true || changes.state === 'active') return true;
  return changes.state === 'draining' && !inUse(state);
}

/**
 * What a removal under way notes in `provider_ref` (`removeDatabase`, create.ts): that its looks
 * passed, and the id of the project whose deletion it asked for. Nothing else writes them.
 */
export const REMOVAL_MARKS = ['removing', 'deletionAsked'] as const;

/** What the gate judges of the registry: the row's state and its credentials, sealed. */
interface Subject {
  state: string;
  removing: boolean;
  /** A removal of this database was finished (migration 3016). */
  removed: boolean;
  credentials: string;
}

/** Reads the row of `id`; with `lock`, which needs a transaction, nobody changes it until the end. */
async function readSubject(sql: Queryable, id: string, lock = false): Promise<Subject | null> {
  if (lock) {
    // A statement of its own: the next one sees what was committed while this one waited.
    await sql.unsafe('select 1 from platform.databases where id = $1 for no key update', [id]);
  }
  const [row] = await sql.unsafe(
    `select d.state, d.provider_ref ? 'removing' as removing, d.removed_ref is not null as removed,
            coalesce((select string_agg(c.role || ' ' || c.sealed, ',' order by c.role)
                        from platform.database_credentials c where c.database_id = d.id), '')
              as credentials
       from platform.databases d where d.id = $1`,
    [id],
  );
  return row ? (row as unknown as Subject) : null;
}

/** Runs `work` in a transaction of its own, or in the caller's when `sql` is one. */
async function within<T>(sql: Queryable, work: (tx: Queryable) => Promise<T>): Promise<T> {
  return 'begin' in sql ? ((await (sql as postgres.Sql).begin(work)) as T) : await work(sql);
}

const unknownDatabase = (id: string): DatabasesError =>
  new DatabasesError(`no database ${id} in the registry`);
const stateChanged = (id: string): DatabasesError =>
  new DatabasesError(`the state of database ${id} was changed during the run`);
const wasRemoved = (id: string): DatabasesError =>
  new DatabasesError(
    `database ${id} was removed, so its row stays as it is; an id is never used for a second database`,
  );
const credentialChanged = (id: string): DatabasesError =>
  new DatabasesError(`a credential of database ${id} was changed during the run`);

/**
 * Changes the given columns of one row (`updated_at` set). A change that brings the database into
 * service (`comesIntoService`) first passes `requireMigrated` and `requireSafeRoles`; any other one,
 * so every way out of service, asks nothing of the database or its credentials. `ctx` is for the
 * gate. `DATABASE_IN_USE` of the state guard is a plain sentence. With `expected` the row must be in
 * that state.
 *
 * The gate logs in to another server while a sign-up may wait for the row (`platform.tenants_place`),
 * so it looks first and holds no lock. The update then holds only for what was looked at: the same
 * state and the same credentials. In its transaction it leaves in `platform.database_checks` that the
 * gate was passed, which is what lets staff open the database again.
 *
 * A row whose removal has begun or was finished takes no other state, host or reference: the marks of
 * a removal (`REMOVAL_MARKS`) hold only for the row they were set on and are never written here, and
 * a database that was removed never comes back. A removal that finds that the database is not to be
 * dropped takes its marks out itself, and then the row can be changed again.
 */
export async function setDatabase(
  sql: Queryable,
  args: DatabaseChanges,
  ctx: GateContext = { vars: {}, keys: [], secrets: [] },
  expected?: DatabaseState,
): Promise<void> {
  const { id } = args;
  const before = await readSubject(sql, id);
  if (!before) throw unknownDatabase(id);
  for (const mark of REMOVAL_MARKS) {
    if (args.providerRef && Object.hasOwn(args.providerRef, mark)) {
      throw new DatabasesError(`the mark ${mark} is set only by the removal of a database`);
    }
  }
  const keepsRow =
    (args.state === undefined || args.state === 'retired') &&
    args.host === undefined &&
    args.providerRef === undefined;
  // Before the gate, which would say that it lacks a credential.
  if (before.removed && !keepsRow) throw wasRemoved(id);
  if (expected !== undefined && before.state !== expected) throw stateChanged(id);
  const looked = comesIntoService(before.state, args);
  if (looked) {
    await requireMigrated(sql, id, ctx);
    await requireSafeRoles(sql, id, ctx);
  }

  const sets: string[] = [];
  const params: postgres.ParameterOrJSON<never>[] = [id];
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

  try {
    await within(sql, async (tx) => {
      const now = await readSubject(tx, id, true);
      if (!now) throw unknownDatabase(id);
      if (now.removed && !keepsRow) throw wasRemoved(id);
      if (now.removing && !keepsRow) {
        throw new DatabasesError(
          `the removal of database ${id} has begun, so its state, host and reference stay; finish the removal`,
        );
      }
      // What only closes a database is never refused for a change beside it.
      if (comesIntoService(now.state, args) || expected !== undefined) {
        if (now.state !== before.state) throw stateChanged(id);
        if (now.credentials !== before.credentials) throw credentialChanged(id);
      }
      await tx.unsafe(`update platform.databases set ${sets.join(', ')} where id = $1`, params);
      // A row that stays `preparing` can still be given up: it is not checked before it is opened.
      // Nor is one whose credentials are others by now, when the change only closes it by then.
      const state = args.state ?? now.state;
      const same = now.credentials === before.credentials;
      if (looked && same && state !== 'preparing' && state !== 'retired') {
        await tx.unsafe(
          `insert into platform.database_checks (database_id) values ($1)
           on conflict (database_id) do update set checked_at = now()`,
          [id],
        );
      }
    });
  } catch (e) {
    if ((e as { message?: unknown } | null)?.message === 'DATABASE_IN_USE') {
      throw new DatabasesError(
        args.state === 'preparing'
          ? `database ${id} still serves tenants, so it cannot be set to preparing; ` +
              'if a release cannot reach it, store its migrator credential again with set-credential'
          : `database ${id} still serves tenants, so it cannot be disabled or retired`,
      );
    }
    throw e;
  }
}

/**
 * Seals `url` (already checked) under the first key of the ring of `role` and stores it for
 * `(id, role)`. Returns the key id used. The database must be in the registry. The gate looked at the credential before, so
 * with another one of `client`, `admin`, `dispatch` or `migrator` staff may not open the database
 * until it has passed again; one that is open goes on serving. That of `backup` ends nothing: no
 * server process logs in with it.
 */
export async function setCredential(
  sql: Queryable,
  { id, role }: CredentialRef,
  url: string,
  rings: KeyRings | RingKey[],
): Promise<string> {
  const keys = ringOf(role, rings);
  const first = keys[0];
  if (!first) throw new DatabasesError(noKeys(role));
  const sealed = sealSecret(url, credentialAad(id, role), keys);
  await within(sql, async (tx) => {
    // The lock is the one an update of the row takes, by staff too: one of the two comes first.
    if (!(await readSubject(tx, id, true))) throw unknownDatabase(id);
    await tx.unsafe(
      `insert into platform.database_credentials (database_id, role, sealed, key_id)
       values ($1, $2, $3, $4)
       on conflict (database_id, role)
       do update set sealed = excluded.sealed, key_id = excluded.key_id, updated_at = now()`,
      [id, role, sealed, first.kid],
    );
    if (role !== 'backup') {
      await tx.unsafe('delete from platform.database_checks where database_id = $1', [id]);
    }
  });
  return first.kid;
}

/**
 * `setCredential` for the operator's command, which looks at a credential of a database in use
 * before it is stored: from then on processes log in with it, and no gate follows. The migrator's
 * must reach a database that says it is `id`; every other one what the migrator reaches. So of a
 * database that moved to another server the migrator's is replaced first.
 */
export async function replaceCredential(
  sql: Queryable,
  ref: CredentialRef,
  url: string,
  ctx: GateContext,
): Promise<string> {
  const { id, role } = ref;
  const before = await readSubject(sql, id);
  if (!before) throw unknownDatabase(id);
  const looked = inUse(before.state);
  if (looked) {
    const allowed = { standby: await hasStandby(sql, id), lines: ctx.roles };
    if (role === 'migrator') await requireOwnLogin(ref, url, allowed);
    else {
      const migrator = await migratorUrl(sql, id, ctx);
      await requireLoginsBeside(id, migrator, [ref], async () => url, allowed);
    }
  }
  return await within(sql, async (tx) => {
    const now = await readSubject(tx, id, true);
    if (now && inUse(now.state)) {
      if (!looked) throw stateChanged(id);
      if (now.credentials !== before.credentials) throw credentialChanged(id);
    }
    return await setCredential(tx, ref, url, ctx);
  });
}

/**
 * The opened credential of `(id, role)`: a secret, opened with the ring of `role` and no other. Null
 * when no row is stored; a refusal naming the id and the role when it does not open or no key is set.
 */
export async function openCredential(
  sql: Queryable,
  { id, role }: CredentialRef,
  rings: KeyRings | RingKey[],
): Promise<string | null> {
  const [row] = await sql.unsafe(
    `select sealed from platform.database_credentials where database_id = $1 and role = $2`,
    [id, role],
  );
  if (!row) return null;
  const cannot = (why: string) =>
    new DatabasesError(`the ${role} credential of ${id} cannot be opened: ${why}`);
  let keys: RingKey[];
  try {
    keys = ringOf(role, rings);
  } catch (e) {
    // A malformed ring: the message names the variable and the entry.
    throw e instanceof DbEnvError ? cannot(e.message) : e;
  }
  if (keys.length === 0) throw cannot(noKeys(role));
  try {
    return openSecret(String(row.sealed), credentialAad(id, role), keys);
  } catch {
    const which = role === 'dispatch' ? ` of ${ringVariable(role)}` : '';
    throw new DatabasesError(`the ${role} credential of ${id} does not open with the keys${which}`);
  }
}

/** The key id a sealed value names (its second part), or '' when it has none. */
const kidOf = (sealed: string): string => sealed.split('.')[1] ?? '';

/** What a reseal of one ring did; the counts go by the key id a value was sealed with before. */
export interface ResealResult {
  first: string;
  changed: Record<string, number>;
  /** The `dispatch` rows that were still under DATABASE_SECRET_KEYS, by its key id. */
  moved: Record<string, number>;
  unchanged: number;
  /** The databases in `preparing`: a creation that runs stores under the first key it read. */
  preparing: string[];
}

/** The text of `sealed` when one of `keys` opens it, else null. */
function openedWith(sealed: string, aad: string, keys: RingKey[]): string | null {
  try {
    return openSecret(sealed, aad, keys);
  } catch {
    return null;
  }
}

/**
 * Re-encrypts every credential of one ring that its first key does not open with that key, in one
 * transaction: all of them or none. Whether a row is done already is told by opening it: both rings
 * can have a key of the same name. `older` opens what `keys` does not; `refuse` gets the rows that
 * open with neither and answers the error that ends the run.
 */
async function resealRing(
  sql: postgres.Sql,
  rowsOf: string,
  keys: RingKey[],
  older: RingKey[],
  refuse: (unopened: CredentialRef[]) => DatabasesError,
): Promise<ResealResult> {
  const first = keys[0] as RingKey;
  return await sql.begin(async (tx) => {
    const rows = await tx.unsafe(
      `select database_id, role, sealed, key_id from platform.database_credentials
        where ${rowsOf} order by database_id, role for update`,
    );
    const making = await tx.unsafe(
      `select id from platform.databases where state = 'preparing' order by id`,
    );
    const preparing = making.map((row) => String(row.id));
    const result: ResealResult = {
      first: first.kid,
      changed: {},
      moved: {},
      unchanged: 0,
      preparing,
    };
    const unopened: CredentialRef[] = [];
    for (const row of rows) {
      const ref = { id: String(row.database_id), role: String(row.role) };
      const sealed = String(row.sealed);
      const aad = credentialAad(ref.id, ref.role);
      const done = openedWith(sealed, aad, [first]);
      if (done !== null && String(row.key_id) === first.kid) {
        result.unchanged += 1;
        continue;
      }
      const own = done ?? openedWith(sealed, aad, keys);
      const url = own ?? openedWith(sealed, aad, older);
      if (url === null) {
        unopened.push(ref);
        continue;
      }
      await tx.unsafe(
        `update platform.database_credentials
            set sealed = $3, key_id = $4, updated_at = now()
          where database_id = $1 and role = $2`,
        [ref.id, ref.role, done === null ? sealSecret(url, aad, keys) : sealed, first.kid],
      );
      const counts = own === null ? result.moved : result.changed;
      counts[kidOf(sealed)] = (counts[kidOf(sealed)] ?? 0) + 1;
    }
    if (unopened.length > 0) throw refuse(unopened);
    return result;
  });
}

/**
 * Brings the credentials under DATABASE_SECRET_KEYS, those of every role but `dispatch`, under its
 * first key, in one transaction: a value that opens with no key of the list stops the whole run
 * with nothing changed. A creation under way does not hold it up: a rotation after a leak may not
 * wait for one that broke off.
 */
export async function resealCredentials(
  sql: postgres.Sql,
  rings: KeyRings | RingKey[],
): Promise<ResealResult> {
  const keys = ringOf('client', rings);
  if (keys.length === 0) throw new DatabasesError(NO_KEYS);
  return await resealRing(
    sql,
    "role <> 'dispatch'",
    keys,
    [],
    ([row]) =>
      new DatabasesError(
        `the credential of ${row?.id} for role ${row?.role} does not open with the keys; nothing was changed`,
      ),
  );
}

/**
 * The same for the credentials of `dispatch` under their own ring, in a transaction of its own, so
 * a rotation of the other ring never waits for this one. A row from before there were two rings
 * opens with DATABASE_SECRET_KEYS and moves; this is the one place that opens such a row with it.
 * Null when there is no such credential and no ring; without the ring, or with a row that opens
 * with neither, a refusal that names the variable or the ids, and every row stays.
 */
export async function resealDispatchCredentials(
  sql: postgres.Sql,
  rings: KeyRings,
): Promise<ResealResult | null> {
  const variable = ringVariable('dispatch');
  const named = (ids: string[]): string => `the dispatch credentials of ${ids.join(', ')}`;
  const keys = ringOf('dispatch', rings);
  if (keys.length === 0) {
    const rows = await sql.unsafe(
      `select database_id from platform.database_credentials where role = 'dispatch' order by 1`,
    );
    if (rows.length === 0) return null;
    const ids = rows.map((row) => String(row.database_id));
    throw new DatabasesError(`${variable} is not set; ${named(ids)} stay as they are`);
  }
  return await resealRing(
    sql,
    "role = 'dispatch'",
    keys,
    rings.keys,
    (rows) =>
      new DatabasesError(
        `${named(rows.map(({ id }) => id))} open neither with ${variable} nor with ` +
          `${ringVariable('client')}; no dispatch credential was changed`,
      ),
  );
}
