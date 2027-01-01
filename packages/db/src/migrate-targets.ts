// Which databases are migrated, and in what order (docs/design/part-30.md 2.9; TS6BS07): the
// platform database, then the tenant databases of the environment, then those only the registry
// knows. `migrationTargets` is the one place that decides it; `pnpm db:migrate --all` and the
// owner commands of this track walk its list, and part 31's standby adds its databases here.
//
// Owner code on the migrator's connections: nothing here is exported from the package entry. A
// target's `url` is a secret and leaves this file in that field and by `sealedUrl` only; every error is a fixed
// sentence (`DatabasesError`) with ids, role names and an error code at most, without a cause.
import type { DatabaseKind, DatabaseState } from './contract.ts';
import { commandEnv, type Env, loadDbEnv } from './env.ts';
import { assertDirectUrl, connect, ownDatabaseId } from './migrate.ts';
import { DatabasesError, openCredential } from './registry-write.ts';
import { loadSecretKeys, type RingKey } from './seal.ts';

/** Why a target has no URL: no `migrator` credential is stored, or it does not open (no key). */
export type TargetProblem = 'no_credential' | 'credential_not_opened';

/** What a run says about a target it cannot reach. */
export const TARGET_PROBLEMS: Readonly<Record<TargetProblem, string>> = {
  no_credential: 'it has no migrator credential in the registry',
  credential_not_opened: 'its migrator credential does not open with DATABASE_SECRET_KEYS',
};

export interface MigrationTarget {
  /** `platform`, or the id of a tenant database. */
  id: string;
  /** `shared` for a database of the environment that is not registered. */
  kind: 'platform' | DatabaseKind;
  /** The state of its registry row; null without one. */
  state: DatabaseState | null;
  /** The migrator's URL, a secret; null with a `problem`. */
  url: string | null;
  /** Whether `platform.databases` holds a row of this id. */
  registered: boolean;
  problem?: TargetProblem;
}

/** The caller's variables that a target of `commandEnv` would drop; the last two are the seam for the Neon host. */
const CARRIED = ['DATABASE_SECRET_KEYS', 'NEON_API_KEY', 'NEON_API_URL'] as const;

/**
 * `commandEnv(target, env)` with the caller's own `DATABASE_SECRET_KEYS`, `NEON_API_KEY` and
 * `NEON_API_URL`, where they are set: a local target answers URLs only, and without the keys no
 * sealed credential of its registry would open.
 */
export function registryEnv(target: string | undefined, env: Env = process.env): Env {
  const out: Env = { ...commandEnv(target, env) };
  for (const name of CARRIED) if (env[name]) out[name] = env[name];
  return out;
}

/** ` (<code>)` of a driver or network error (an SQLSTATE, `ECONNREFUSED`), else ''. */
export function codeSuffix(error: unknown): string {
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === 'string' && /^[A-Z0-9_]{1,40}$/.test(code) ? ` (${code})` : '';
}

interface RegistryRow {
  id: string;
  kind: DatabaseKind;
  state: DatabaseState;
  /** Whether a tenant row, of any status, points at it. */
  serves: boolean;
}

/** The keys of `env`; none when they are missing or malformed, so that no credential opens. */
function keysOf(env: Env): RingKey[] {
  try {
    return loadSecretKeys(env);
  } catch {
    return [];
  }
}

/**
 * The tenant databases of the environment in its order, and the registry rows it does not name
 * for which `wanted` holds, by id, each with the migrator's URL. Everything is read on one migrator
 * connection to the platform database, past the caches of registry.ts. Without the columns of
 * migration 3000 there are no registry rows.
 */
async function readTargets(
  env: Env,
  wanted: (row: RegistryRow) => boolean,
): Promise<{ platformUrl: string; named: MigrationTarget[]; others: MigrationTarget[] }> {
  const { platformUrl, tenantUrls } = loadDbEnv('migrator', env);
  const keys = keysOf(env);
  const rows = new Map<string, RegistryRow>();
  const others: MigrationTarget[] = [];
  const sql = connect(platformUrl);
  try {
    const [columns] = await sql.unsafe(
      `select count(*)::int as n from pg_catalog.pg_attribute
        where attrelid = to_regclass('platform.databases') and attname in ('kind', 'state')`,
    );
    if (Number(columns?.n) === 2) {
      const found = await sql.unsafe(
        `select d.id, d.kind, d.state,
                exists (select 1 from platform.tenants t where t.database_id = d.id) as serves
           from platform.databases d`,
      );
      for (const r of found) {
        const id = String(r.id);
        rows.set(id, {
          id,
          kind: r.kind as DatabaseKind,
          state: r.state as DatabaseState,
          serves: r.serves === true,
        });
      }
    }
    // Sorted here, not in SQL: the order does not depend on the collation of the server.
    for (const id of [...rows.keys()].sort()) {
      const row = rows.get(id) as RegistryRow;
      if (Object.hasOwn(tenantUrls, id) || !wanted(row)) continue;
      const { kind, state } = row;
      const target: MigrationTarget = { id, kind, state, url: null, registered: true };
      try {
        target.url = await openCredential(sql, { id, role: 'migrator' }, keys);
        if (target.url === null) target.problem = 'no_credential';
      } catch (e) {
        if (!(e instanceof DatabasesError)) throw e;
        target.problem = 'credential_not_opened';
      }
      others.push(target);
    }
  } catch (e) {
    throw new DatabasesError(
      `the registry of the platform database cannot be read as the migrator${codeSuffix(e)}`,
    );
  } finally {
    await sql.end({ timeout: 5 });
  }
  const named = Object.entries(tenantUrls).map(([id, url]): MigrationTarget => {
    const row = rows.get(id);
    return {
      id,
      kind: row?.kind ?? 'shared',
      state: row?.state ?? null,
      url,
      registered: row !== undefined,
    };
  });
  return { platformUrl, named, others };
}

/** The states whose databases are migrated: one that is `disabled` or `retired` holds nothing back. */
const MIGRATED_STATES: readonly DatabaseState[] = ['preparing', 'active', 'draining'];
const MIGRATED_KINDS: readonly DatabaseKind[] = ['shared', 'dedicated', 'restore'];
/** Those of them that owner work after a migration visits: a `preparing` one is not in use yet. */
const IN_USE: readonly DatabaseState[] = ['active', 'draining'];

/**
 * Every database a release migrates, in order: the platform database (id `platform`), the tenant
 * databases of the environment, then the registry's own by id. A `preparing` row without a
 * migrator credential is not a database yet: it is left out, with one log line
 * `db.migrate_skipped`, unless a tenant points at it, who is served whatever the state says. Any
 * other row without a URL stays, with its `problem`. `env` is what `registryEnv` answers, as by
 * default.
 */
export async function migrationTargets(
  env: Env = registryEnv(undefined),
): Promise<MigrationTarget[]> {
  const serving = new Set<string>();
  const { platformUrl, named, others } = await readTargets(env, (row) => {
    if (row.serves) serving.add(row.id);
    return MIGRATED_STATES.includes(row.state) && MIGRATED_KINDS.includes(row.kind);
  });
  const unmade = (t: MigrationTarget): boolean =>
    t.state === 'preparing' && t.problem === 'no_credential' && !serving.has(t.id);
  const skipped = others.filter(unmade).map((t) => t.id);
  if (skipped.length > 0) {
    console.warn(`db.migrate_skipped ${JSON.stringify({ ids: skipped })}`);
  }
  return [
    { id: 'platform', kind: 'platform', state: null, url: platformUrl, registered: false },
    ...named,
    ...others.filter((t) => !unmade(t)),
  ];
}

/**
 * The one tenant database `id` (`pnpm db:migrate --database <id>`): the environment's, else the
 * registry's in any state but `retired`; null when neither knows it.
 */
export async function migrationTarget(id: string, env: Env): Promise<MigrationTarget | null> {
  const { named, others } = await readTargets(
    env,
    (row) => row.id === id && row.state !== 'retired',
  );
  return [...named, ...others].find((t) => t.id === id) ?? null;
}

/**
 * The migrator's URL of the database `id`, which `env` does not name, for a command that writes there
 * at once: only after the database behind it said that it is `id`, for a sealed URL can be replaced by
 * one of another database. Throws `DatabasesError` with the id and the reason when there is none.
 */
export async function sealedUrl(id: string, env: Env): Promise<string> {
  const refused = (why: string) => new DatabasesError(`database ${id}: ${why}`);
  const target = await migrationTarget(id, env);
  if (target === null) throw refused('the registry does not hold it, or it is retired');
  if (target.url === null) throw refused(TARGET_PROBLEMS[target.problem ?? 'no_credential']);
  try {
    assertDirectUrl(target.url);
  } catch {
    throw refused('its migrator URL is not a direct database URL');
  }
  const sql = connect(target.url);
  let own: string | null;
  try {
    own = await ownDatabaseId(sql);
  } catch (e) {
    throw refused(`it could not be opened as the migrator${codeSuffix(e)}`);
  } finally {
    await sql.end({ timeout: 5 });
  }
  if (own !== id) {
    const holds = own === null ? 'no id of its own' : 'the id of another database';
    throw refused(`the database its URL reaches holds ${holds}`);
  }
  return target.url;
}

/**
 * Whether `target` is reached by the sealed credential of its registry row: `env` does not name it.
 * Such a URL can be replaced by one of another database, so the id the database holds is looked at.
 */
export const isSealedTarget = (target: MigrationTarget, env: Env): boolean =>
  target.registered && !Object.hasOwn(loadDbEnv('migrator', env).tenantUrls, target.id);

/**
 * The ids of those `targets` whose database must hold its own id before a release does anything
 * there or calls it migrated: reached by a sealed credential, `active`, or `draining` while a tenant
 * lives there, and migrated before (`platform.database_versions` has its row, written after the id).
 * A row registered `active` on an empty database is not one of them until its first run. A database
 * that was lost and made anew is let through once it is `draining` without a tenant: it serves nobody
 * (`pnpm db:databases set`, and tools/db/regions-target.mjs for the local target).
 */
export async function mustHoldOwnId(
  targets: readonly MigrationTarget[],
  env: Env,
): Promise<ReadonlySet<string>> {
  const ids = targets
    .filter((t) => t.url !== null && t.state !== null && IN_USE.includes(t.state))
    .filter((t) => isSealedTarget(t, env))
    .map((t) => t.id);
  if (ids.length === 0) return new Set();
  const sql = connect(loadDbEnv('migrator', env).platformUrl);
  try {
    const [table] = await sql.unsafe(
      `select to_regclass('platform.database_versions') is not null as present`,
    );
    if (table?.present !== true) return new Set();
    const rows = await sql.unsafe(
      `select v.database_id from platform.database_versions v
         join platform.databases d on d.id = v.database_id
        where v.database_id = any($1::text[])
          and (d.state = 'active'
               or exists (select 1 from platform.tenants t where t.database_id = d.id))`,
      [ids],
    );
    return new Set(rows.map((r) => String(r.database_id)));
  } catch (e) {
    throw new DatabasesError(
      `the registry of the platform database cannot be read as the migrator${codeSuffix(e)}`,
    );
  } finally {
    await sql.end({ timeout: 5 });
  }
}

/**
 * The tenant databases that owner work after a migration visits (TS6BS09): those of
 * `migrationTargets` without the platform and without a `preparing` one of the registry. The
 * databases of the environment come first, in its order and whatever the state of their row, as
 * these commands always took them. One without a URL stays, with its `problem`: the caller says
 * so. `env` is what `registryEnv` answers.
 */
export async function ownerTargets(env: Env = registryEnv(undefined)): Promise<MigrationTarget[]> {
  const { named, others } = await readTargets(env, (row) => IN_USE.includes(row.state));
  return [...named, ...others];
}

/**
 * The ids of `ownerTargets` for an online step or a command that changes every database: one of
 * them that cannot be reached throws, naming its id. That is the difference from
 * `tenantDatabaseIds({ role: 'migrator' })` (registry.ts), which leaves such a database out with a
 * log line: right where a later run comes back to it, wrong for a step, which is recorded as done
 * for the whole platform and would never visit the database. A `disabled` database is left out,
 * with one log line `db.owner_step_skipped` naming the ids: a step already done does not
 * come back to it once it is enabled again.
 */
export async function migratorDatabaseIds(env: Env = registryEnv(undefined)): Promise<string[]> {
  const { named, others } = await readTargets(
    env,
    (row) => IN_USE.includes(row.state) || row.state === 'disabled',
  );
  const visited = others.filter((t) => t.state !== 'disabled');
  const unreached = visited.flatMap((t) =>
    t.problem ? [`${t.id} (${TARGET_PROBLEMS[t.problem]})`] : [],
  );
  if (unreached.length > 0) {
    throw new DatabasesError(
      `nothing was started, because the migrator cannot reach every database: ${unreached.join(', ')}`,
    );
  }
  const disabled = others.filter((t) => t.state === 'disabled').map((t) => t.id);
  if (disabled.length > 0) {
    console.warn(`db.owner_step_skipped ${JSON.stringify({ ids: disabled })}`);
  }
  return [...named, ...visited].map((t) => t.id);
}
