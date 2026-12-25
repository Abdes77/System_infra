// The reach of a tenant database (track T12H, Q12.91): as which role this process opens it for
// background work of the staff side. Platform tables stay with `erp_admin`, and so does the role of
// the process; a tenant database is opened as `erp_ops`, as `erp_admin` or, by this process, not at
// all.
//
// The database decides, never a missing address: its state (`staff_reach.state()`, ops-reach.ts) is
// asked over the pool that is about to be used. State A: `erp_ops` when it holds what `erp_admin`
// holds, else `erp_admin`, today's path. State B: `erp_ops` or nobody. A pool whose database says
// it is another one is never used: a purge there sets no tenant that would refuse it, deletes
// nothing and would end as done.
//
// An answer is kept for a minute, `off` never. A kept one that is wrong by now (a flip, a
// give-back) is met by a 42501 before anything ran; `forgetReach` and one more look follow it
// (tenant-db.ts).
import { AsyncLocalStorage } from 'node:async_hooks';
import type { DatabaseEntry, DbRole } from './contract.ts';
import { SealError, UnknownDatabaseError } from './contract.ts';
import { currentDbRole } from './db-role.ts';
import {
  commandEnv,
  DbEnvError,
  type Env,
  isLoopbackUrl,
  loadDbEnv,
  opsConfigured,
  platformUrlOf,
  tenantUrlOf,
} from './env.ts';
import { type ReachState, reachDifference } from './ops-reach.ts';
import { listDatabases, SERVED_KINDS, SERVED_STATES } from './registry.ts';
import { unsafeRoleReason } from './role-safety.ts';
import { openTenantPool, type Sql, tenantStatement } from './tenant-db.ts';

/** How long `ops` and `admin` are kept, in milliseconds. */
export const REACH_KEEP_MS = 60_000;

/**
 * Why a database is not opened as `erp_ops`: `no credential` (no address and no credential that
 * signs in), `missing` (the role or `staff_reach.state()` is not there), `unsafe` (the role, or the
 * login of the address, is not the plain `erp_ops`), `incomplete` (it lacks a right, holds one too
 * many, or no migrate run has noted the database's id yet), `other database` (an address leads
 * elsewhere).
 */
export type ReachWhy = 'missing' | 'unsafe' | 'incomplete' | 'no credential' | 'other database';

export interface TenantReach {
  /** The role to open the database as; `off`: this process does not open it. */
  role: 'ops' | 'admin' | 'off';
  /** Set unless the role is `ops`. */
  why?: ReachWhy;
  /**
   * What `staff_reach.state()` answered over the pool the answer rests on; for `off` over whichever
   * pool named this database. Null when none did, or the function is not there yet.
   */
  state: ReachState | null;
}

/**
 * This process does not reach the tenant database for background work; another host may. Raised
 * before any statement of the caller ran. Names the database id and the reason only.
 */
export class TenantReachOffError extends Error {
  readonly code = 'TENANT_REACH_OFF';
  constructor(
    readonly databaseId: string,
    readonly why: ReachWhy,
  ) {
    super(`this process does not reach tenant database "${databaseId}" (${why})`);
    this.name = 'TenantReachOffError';
  }
}

const codeOf = (error: unknown): string => {
  const code = (error as { code?: unknown } | null | undefined)?.code;
  return typeof code === 'string' ? code : '';
};

/** Whether `error` is PostgreSQL's "permission denied" (SQLSTATE 42501). */
export const isPermissionDenied = (error: unknown): boolean => codeOf(error) === '42501';

/** Why a database could not be opened, for a report: a reason or an error's code, never its message. */
export function unreachedReason(error: unknown): string {
  if (error instanceof TenantReachOffError) return error.why;
  const code = codeOf(error);
  return /^[A-Za-z0-9_.-]{1,64}$/.test(code) ? code : 'error';
}

// ---------------------------------------------------------------------------------------------
// The scope

const SCOPE_KEY = Symbol.for('erp.db.tickReach');
/**
 * One store for the process, on `globalThis` like the storage scopes of tenant-db.ts: an online
 * step loads its own copy of this package, and both copies must see the same scope.
 */
function scopes(): AsyncLocalStorage<true> {
  const holder = globalThis as { [SCOPE_KEY]?: AsyncLocalStorage<true> };
  holder[SCOPE_KEY] ??= new AsyncLocalStorage<true>();
  return holder[SCOPE_KEY];
}

/**
 * Runs `fn`; a transaction in it on a handle of `getTenantDb` that was made without a role opens
 * the tenant's database by `tenantReach`. A role that was named wins, and `platformApi()` and
 * `authDb()` keep the role of the process. Set once at the entry of a tick: calls beside it never
 * see the scope, and it ends with `fn`, however that ends.
 */
export function withTickReach<T>(fn: () => T): T {
  return scopes().run(true, fn);
}

/** Whether the running code is inside `withTickReach`. Internal (tenant-db.ts). */
export const inTickReach = (): boolean => scopes().getStore() === true;

// ---------------------------------------------------------------------------------------------
// The addresses

/**
 * Whether the environment holds addresses of `erp_ops`. Where only `ADMIN_*` is set `commandEnv`
 * answers the local `dev` target, for every role: its address of `erp_ops` counts where the
 * addresses that are set lead to this machine as well, never in a hosted process. Internal to this
 * package.
 */
export function opsAddressed(env?: Env): boolean {
  const given = env ?? process.env;
  const used = commandEnv(undefined, given);
  if (!opsConfigured(used).ok) return false;
  if (used === given) return true;
  return Object.entries(given).every(
    ([name, value]) => !value || !/_DATABASE_URL(_[A-Z0-9_]+)?$/.test(name) || isLoopbackUrl(value),
  );
}

/** `read()`, or undefined where the environment names no address of the role. */
function addressOr<T>(read: () => T): T | undefined {
  try {
    return read();
  } catch (error) {
    if (error instanceof DbEnvError) return undefined;
    throw error;
  }
}

/** The ids of the tenant databases the environment names for one of `roles`. */
export function environmentDatabaseIds(roles: readonly DbRole[], env?: Env): string[] {
  const ids = new Set<string>();
  for (const role of roles) {
    if (role === 'ops' && !opsAddressed(env)) continue;
    const named = addressOr(() => loadDbEnv(role, commandEnv(undefined, env)).tenantUrls);
    for (const id of Object.keys(named ?? {})) ids.add(id);
  }
  return [...ids].sort();
}

const ALL_ROLES: readonly DbRole[] = ['client', 'admin', 'ops', 'migrator', 'dispatch'];

/** The databases a loop over all of them serves (`tenantDatabaseIds` takes the same). */
const served = (entry: DatabaseEntry): boolean =>
  SERVED_KINDS.includes(entry.kind) && SERVED_STATES.includes(entry.state);

/**
 * The one list of tenant databases for background work, sorted: every id the environment names for
 * any role, and every database of the registry that is in service, read as the role of the process.
 * No credential is asked for, so a database this process cannot open is in the list too; who uses
 * the list names it (`tenantDatabaseIds({ role })` leaves out what that one role has no credential
 * of).
 */
export async function staffDatabaseIds(env?: Env): Promise<string[]> {
  const listed = await listDatabases({ role: currentDbRole(), env });
  const ids = new Set(environmentDatabaseIds(ALL_ROLES, env));
  for (const entry of listed) if (served(entry)) ids.add(entry.id);
  return [...ids].sort();
}

// ---------------------------------------------------------------------------------------------
// The look

/** What a pool's database says of itself; null: it has no record yet. */
interface Said {
  state: ReachState;
  databaseId: string | null;
  session: string;
  acting: string;
}

const STATE = `select s.state, s.database_id, session_user::pg_catalog.text as session,
       current_user::pg_catalog.text as acting
  from staff_reach.state() s`;
/** SQLSTATE undefined_function and invalid_schema_name. */
const NO_FUNCTION = new Set(['42883', '3F000']);
/** SQLSTATE invalid_password and invalid_authorization_specification: the login itself is refused. */
const LOGIN_REFUSED = new Set(['28P01', '28000']);

async function askState(
  databaseId: string,
  role: 'ops' | 'admin',
  env: Env | undefined,
): Promise<Said | null> {
  const sql = await openTenantPool(databaseId, role, env);
  let rows: Awaited<ReturnType<typeof tenantStatement>>;
  try {
    rows = await tenantStatement(sql, databaseId, role, env, STATE);
  } catch (error) {
    if (NO_FUNCTION.has(codeOf(error))) return null;
    throw error;
  }
  const [row] = rows;
  if (!row) return null;
  return {
    state: row.state === 'B' ? 'B' : 'A',
    databaseId: row.database_id === null ? null : String(row.database_id),
    session: String(row.session),
    acting: String(row.acting),
  };
}

/** The look over the pool of `erp_ops`. */
interface OpsLook {
  /** Null: the pool may be used. */
  why: ReachWhy | null;
  /** The state, once the database has named itself as the one asked for. */
  state: ReachState | null;
  /** The database refused the login: the role may not exist. */
  refused?: true;
}

/** Whether `erp_ops` holds what it needs in the database of `sql`, which is in `state`. */
async function holdsAll(sql: Sql, state: ReachState): Promise<boolean> {
  if (state === 'A') return (await reachDifference(sql)).length === 0;
  const [row] = await sql.unsafe(
    `select exists (select from pg_catalog.pg_namespace n
                     where n.nspname = 'tenant'
                       and pg_catalog.has_schema_privilege('erp_ops', n.oid, 'USAGE')) as held`,
  );
  return row?.held === true;
}

async function lookAsOps(databaseId: string, env: Env | undefined): Promise<OpsLook> {
  if (!opsAddressed(env)) return { why: 'no credential', state: null };
  let said: Said | null;
  try {
    said = await askState(databaseId, 'ops', env);
  } catch (error) {
    // `DbEnvError`: a key ring that does not parse. The other role has the same one, so where that
    // needs a credential of the registry too the error is raised there.
    if (
      error instanceof UnknownDatabaseError ||
      error instanceof SealError ||
      error instanceof DbEnvError
    ) {
      return { why: 'no credential', state: null };
    }
    if (LOGIN_REFUSED.has(codeOf(error)))
      return { why: 'no credential', state: null, refused: true };
    if (isPermissionDenied(error)) return { why: 'incomplete', state: null };
    // Not reachable: an error, not a reason.
    throw error;
  }
  if (!said) return { why: 'missing', state: null };
  if (said.databaseId === null) return { why: 'incomplete', state: null };
  if (said.databaseId.toLowerCase() !== databaseId.toLowerCase()) {
    return { why: 'other database', state: null };
  }
  const { state } = said;
  if (said.session !== 'erp_ops' || said.acting !== 'erp_ops') return { why: 'unsafe', state };
  // Asked for again: `tenantStatement` replaces a pool whose password was rotated.
  const sql = await openTenantPool(databaseId, 'ops', env);
  if ((await unsafeRoleReason(sql, 'erp_ops', 'ops')) !== null) return { why: 'unsafe', state };
  return { why: (await holdsAll(sql, state)) ? null : 'incomplete', state };
}

/** Whether the role `erp_ops` exists, asked as `erp_admin` after its login was refused. */
async function opsExists(databaseId: string, env: Env | undefined): Promise<boolean> {
  const sql = await openTenantPool(databaseId, 'admin', env);
  const [row] = await sql.unsafe(
    `select exists (select from pg_catalog.pg_roles where rolname = 'erp_ops') as there`,
  );
  return row?.there === true;
}

async function look(databaseId: string, env: Env | undefined): Promise<TenantReach> {
  const ops = await lookAsOps(databaseId, env);
  if (ops.why === null) return { role: 'ops', state: ops.state };
  // This very database said B: `erp_admin` holds nothing here, whatever its address.
  if (ops.state === 'B') return { role: 'off', why: ops.why, state: 'B' };

  let said: Said | null;
  try {
    if (!addressOr(() => platformUrlOf('admin', commandEnv(undefined, env)))) {
      throw new UnknownDatabaseError(databaseId);
    }
    said = await askState(databaseId, 'admin', env);
  } catch (error) {
    if (!(error instanceof UnknownDatabaseError)) throw error;
    return { role: 'off', why: ops.why, state: ops.state };
  }
  if (said?.databaseId && said.databaseId.toLowerCase() !== databaseId.toLowerCase()) {
    return { role: 'off', why: 'other database', state: ops.state };
  }
  const why = ops.refused && !(await opsExists(databaseId, env)) ? 'missing' : ops.why;
  // No record yet: today's path.
  if (!said) return { role: 'admin', why, state: null };
  if (said.state === 'A') return { role: 'admin', why, state: 'A' };
  return { role: 'off', why, state: said.databaseId === null ? null : 'B' };
}

// ---------------------------------------------------------------------------------------------
// The kept answers

interface Kept {
  /** When the look began: what it saw is not older. */
  at: number;
  answer: Promise<TenantReach>;
}
const kept = new Map<string, Kept>();

/**
 * Per platform address and database id, as `databaseIds` of tenant-db.ts: every local target calls
 * its database `main`. The addresses the environment names for the database count as well, so a
 * process that is pointed elsewhere (a tool, a test) never gets the answer for the old address.
 */
function keyOf(databaseId: string, env?: Env): string {
  const used = commandEnv(undefined, env);
  const id = databaseId.toLowerCase();
  const roles = ['admin', 'ops'] as const;
  return [
    id,
    addressOr(() => platformUrlOf(currentDbRole(), used)) ?? '',
    ...roles.map((role) => addressOr(() => platformUrlOf(role, used)) ?? ''),
    ...roles.map((role) => addressOr(() => tenantUrlOf(role, id, used)) ?? ''),
  ].join('\0');
}

/**
 * As which role this process opens the tenant database `databaseId` for background work, and why
 * not as `erp_ops`. `ops` and `admin` are kept for `REACH_KEEP_MS`; `off` is asked anew by every
 * call. Calls at the same time share one look. A database that does not answer, or a credential
 * that does not open, is an error and never `off`.
 */
export async function tenantReach(databaseId: string, env?: Env): Promise<TenantReach> {
  if (typeof databaseId !== 'string' || databaseId === '') {
    throw new TypeError('tenantReach: the database id must be a non-empty string');
  }
  const key = keyOf(databaseId, env);
  const hit = kept.get(key);
  const now = Date.now();
  // A clock that was set back counts as expired.
  if (hit && now >= hit.at && now - hit.at < REACH_KEEP_MS) return { ...(await hit.answer) };
  const entry: Kept = { at: now, answer: look(databaseId, env) };
  kept.set(key, entry);
  const drop = (): void => {
    if (kept.get(key) === entry) kept.delete(key);
  };
  try {
    const answer = await entry.answer;
    if (answer.role === 'off') drop();
    return { ...answer };
  } catch (error) {
    drop();
    throw error;
  }
}

/** Drops the kept answer, a look under way included: the next call asks the database again. */
export function forgetReach(databaseId: string, env?: Env): void {
  kept.delete(keyOf(databaseId, env));
}

/** The role of `tenantReach` for an opening; `off` is a `TenantReachOffError`. Internal. */
export async function reachRole(databaseId: string, env?: Env): Promise<'ops' | 'admin'> {
  const { role, why } = await tenantReach(databaseId, env);
  if (role === 'off') throw new TenantReachOffError(databaseId, why ?? 'missing');
  return role;
}
