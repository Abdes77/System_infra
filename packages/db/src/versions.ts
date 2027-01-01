// Whether every migration target has exactly the files of this build (docs/design/part-30.md 2.9;
// TS6BS08): what `pnpm db:versions` prints and what a release waits for. The answer comes from
// each database's own `meta.schema_migrations`, never from `platform.database_versions`, which
// only says what the last good run left there.
//
// Owner code on the migrator's connections: read-only sessions, nothing here is exported from the
// package entry. No answer and no error carries a URL or what a driver said: a database that
// cannot be read, whatever the reason, is `unreachable`. So is one whose sealed credential reaches
// another database: one that holds another id, or none although this one was migrated before.
import postgres from 'postgres';
import type { DatabaseState } from './contract.ts';
import { DbEnvError, type Env } from './env.ts';
import { JSON_TYPES } from './json-types.ts';
import {
  assertDirectUrl,
  defaultMigrationsDir,
  type MigrationKind,
  ownDatabaseId,
  readMigrationFiles,
} from './migrate.ts';
import {
  isSealedTarget,
  type MigrationTarget,
  migrationTargets,
  mustHoldOwnId,
  registryEnv,
} from './migrate-targets.ts';
import { DatabasesError } from './registry-write.ts';

export type VersionStatus = 'ok' | 'behind' | 'changed' | 'ahead' | 'unreachable';

export interface DatabaseVersion {
  /** `platform`, or the id of a tenant database. */
  id: string;
  kind: MigrationTarget['kind'];
  /** The state of its registry row; null without one. */
  state: DatabaseState | null;
  status: VersionStatus;
  /** `behind`: the files of this build it lacks; `changed`: those it has with another checksum. */
  missing: string[];
  /** The files it has that this build does not know, whatever the status. */
  unknown: string[];
}

type BuildFile = Pick<ReturnType<typeof readMigrationFiles>[number], 'name' | 'checksum'>;

const PARALLEL = 4;
const CONNECT_TIMEOUT_S = 10;
/** A read that waits for a lock or a dead disk must not hold the release job for hours. */
const STATEMENT_TIMEOUT_MS = 10_000;

/**
 * Checksum by name of the files of `kind` a database records; none when it was never migrated.
 * `isIt` judges the own id the database holds (null: none); one that is not it throws.
 */
async function recordedFiles(
  url: string,
  kind: MigrationKind,
  isIt?: (ownId: string | null) => boolean,
): Promise<Map<string, string>> {
  assertDirectUrl(url);
  const sql = postgres(url, {
    max: 1,
    connect_timeout: CONNECT_TIMEOUT_S,
    onnotice: () => {},
    types: JSON_TYPES,
    connection: { default_transaction_read_only: true, statement_timeout: STATEMENT_TIMEOUT_MS },
  });
  // `connect_timeout` bounds one attempt; the driver tries a server that hangs up again and again.
  const late = setTimeout(
    () => void sql.end({ timeout: 0 }).catch(() => {}),
    CONNECT_TIMEOUT_S * 1000,
  );
  try {
    const [table] = await sql.unsafe(
      `select to_regclass('meta.schema_migrations') is not null as present`,
    );
    clearTimeout(late);
    if (isIt && !isIt(await ownDatabaseId(sql))) {
      throw new DatabasesError('the database its URL reaches is another one');
    }
    if (!table?.present) return new Map();
    const rows = await sql.unsafe(
      'select name, checksum from meta.schema_migrations where kind = $1',
      [kind],
    );
    return new Map(rows.map((r) => [String(r.name), String(r.checksum)]));
  } finally {
    clearTimeout(late);
    await sql.end({ timeout: 5 });
  }
}

function compare(
  build: readonly BuildFile[],
  recorded: ReadonlyMap<string, string>,
): Pick<DatabaseVersion, 'status' | 'missing' | 'unknown'> {
  const known = new Set(build.map((f) => f.name));
  const unknown = [...recorded.keys()].filter((name) => !known.has(name)).sort();
  const changed = build.filter((f) => recorded.has(f.name) && recorded.get(f.name) !== f.checksum);
  if (changed.length > 0) {
    return { status: 'changed', missing: changed.map((f) => f.name), unknown };
  }
  const missing = build.filter((f) => !recorded.has(f.name)).map((f) => f.name);
  if (missing.length > 0) return { status: 'behind', missing, unknown };
  return { status: unknown.length > 0 ? 'ahead' : 'ok', missing, unknown };
}

/** `migrationTargets`, with a fixed sentence for a platform URL that `connect` refuses. */
async function targetsOf(env: Env): Promise<MigrationTarget[]> {
  try {
    return await migrationTargets(env);
  } catch (e) {
    if (e instanceof DatabasesError || e instanceof DbEnvError) throw e;
    throw new DatabasesError(
      'the migrator URL of the platform database is not valid or names a pooler',
    );
  }
}

/**
 * What every database of `migrationTargets` has, in that order, read four at a time. Writes
 * nothing. Rejects only when there is no list to answer for: the platform database, which holds
 * the registry, cannot be read, or the environment names none. `env` is what `registryEnv`
 * answers, as by default.
 */
export async function databaseVersions(
  env: Env = registryEnv(undefined),
  opts: { migrationsDir?: string } = {},
): Promise<DatabaseVersion[]> {
  const dir = opts.migrationsDir ?? defaultMigrationsDir;
  const files = {
    platform: readMigrationFiles(dir, 'platform'),
    tenant: readMigrationFiles(dir, 'tenant'),
  };
  const targets = await targetsOf(env);
  const mustHold = await mustHoldOwnId(targets, env);
  const one = async (target: MigrationTarget): Promise<DatabaseVersion> => {
    const { id, kind, state, url } = target;
    const fileKind = kind === 'platform' ? 'platform' : 'tenant';
    try {
      if (url !== null) {
        const isIt = (own: string | null) => (own === null ? !mustHold.has(id) : own === id);
        const sealed = isSealedTarget(target, env);
        const recorded = await recordedFiles(url, fileKind, sealed ? isIt : undefined);
        return { id, kind, state, ...compare(files[fileKind], recorded) };
      }
    } catch {
      // Whatever it was, a driver's words can hold a host or a user: the status says enough.
    }
    return { id, kind, state, status: 'unreachable', missing: [], unknown: [] };
  };
  const out: DatabaseVersion[] = [];
  const queue = [...targets.entries()];
  const lane = async (): Promise<void> => {
    for (let next = queue.shift(); next; next = queue.shift()) out[next[0]] = await one(next[1]);
  };
  await Promise.all(Array.from({ length: PARALLEL }, lane));
  return out;
}
